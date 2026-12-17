/**
 * Medication schedules, reminders and the dose log (patient portal).
 *
 * Safety rules built in here:
 *  - Reminders are only created from an active, untampered prescription that belongs to the
 *    patient. The prescriber's instructions are copied and cannot be edited by the patient.
 *  - The reminder times must match the prescribed frequency when it can be read ("twice daily"
 *    needs two times; "every 8 hours" needs times about 8 hours apart). Otherwise the patient
 *    sets the times and confirms they follow the instructions.
 *  - "When needed" medicines get no timed reminders (a reminder could prompt unnecessary doses);
 *    the patient can still log the doses they take.
 *  - A missed-dose notice never tells the patient to take an extra or double dose. It points to
 *    the leaflet, pharmacist or doctor.
 *  - Email and push previews are generic unless the patient chose to show details.
 *  - When the doctor cancels a prescription the reminders stop; when the doctor changes it they
 *    pause until the patient sets them up from the new version.
 */
import mongoose from 'mongoose';
import { DateTime } from 'luxon';
import { MedicationDose, MedicationSchedule } from './medication.model.js';
import { Prescription } from '../prescriptions/prescription.model.js';
import { verifyIntegrity } from '../prescriptions/prescriptions.service.js';
import { Notification } from '../notifications/notification.model.js';
import { notify } from '../notifications/notifications.service.js';
import { User } from '../users/user.model.js';
import { registerPeriodicTask } from '../jobs/queue.js';
import { EVENTS, onEvent } from '../../common/events.js';
import { errors } from '../../common/errors.js';
import { paginationMeta, toSkipLimit } from '../../common/utils/pagination.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  addDays, checkAgainstPrescription, courseEndDate, isSlot, localDay, localTime, nextDoseAfter, parseFrequency, slotsBetween, slotsOnDay,
} from './schedule.js';

const MINUTE = 60_000;
const REMINDER_LATE_WINDOW_MS = 30 * MINUTE; // a reminder more than 30 minutes late is not sent
const MISSED_ALERT_WINDOW_MS = 6 * 60 * MINUTE; // nor a missed-dose notice more than 6 hours late
const EARLY_RECORD_MS = 2 * 60 * MINUTE; // a dose can be recorded from 2 hours before its time
const LATE_RECORD_MS = 7 * 24 * 60 * MINUTE; // and changed for 7 days after
const AS_NEEDED_BACKDATE_MS = 3 * 24 * 60 * MINUTE;
const START_AHEAD_DAYS = 30;
const MAX_CATCH_UP = 50;

const medicineLabel = (s) => [s.medicine.name, s.medicine.strength].filter(Boolean).join(' ');
const objectIdOf = (id) => new mongoose.Types.ObjectId(String(id));

async function patientZone(patientId) {
  const user = await User.findById(patientId).select('timezone').lean();
  return user?.timezone || env.DEFAULT_TIMEZONE;
}

// ----- Serialisation -----

export function serializeSchedule(s, prescriptionStatus = null) {
  return {
    id: String(s._id),
    status: s.status,
    pausedReason: s.pausedReason ?? null,
    stoppedReason: s.stoppedReason ?? null,
    statusChangedAt: s.statusChangedAt ?? null,
    mode: s.mode,
    medicine: { name: s.medicine.name, strength: s.medicine.strength ?? null, form: s.medicine.form ?? null, route: s.medicine.route ?? null },
    instructions: {
      dose: s.instructions.dose,
      frequency: s.instructions.frequency,
      durationDays: s.instructions.durationDays ?? null,
      asNeeded: Boolean(s.instructions.asNeeded),
      quantity: s.instructions.quantity ?? null,
      text: s.instructions.text ?? null,
    },
    prescription: {
      id: String(s.prescription),
      referenceCode: s.instructions.referenceCode,
      version: s.instructions.version,
      prescriber: s.instructions.prescriber,
      issuedAt: s.instructions.issuedAt,
      status: prescriptionStatus,
    },
    frequency: {
      kind: s.frequency.kind,
      label: s.frequency.label,
      dosesPerDay: s.frequency.dosesPerDay ?? null,
      everyDays: s.frequency.everyDays ?? null,
      daysPerWeek: s.frequency.daysPerWeek ?? null,
      everyHours: s.frequency.everyHours ?? null,
    },
    times: [...s.times].sort(),
    everyDays: s.everyDays,
    weekdays: s.weekdays,
    timezone: s.timezone,
    startDate: s.startDate,
    endDate: s.endDate ?? null,
    reminders: {
      enabled: s.reminders.enabled,
      push: s.reminders.push,
      email: s.reminders.email,
      missedDoseAlert: s.reminders.missedDoseAlert,
      graceMinutes: s.reminders.graceMinutes,
    },
    nextDoseAt: s.nextDoseAt ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function serializeDose(d, schedule, notification) {
  return {
    id: String(d._id),
    scheduleId: String(d.schedule),
    medicine: schedule ? { name: schedule.medicine.name, strength: schedule.medicine.strength ?? null } : null,
    dose: schedule?.instructions.dose ?? null,
    scheduledFor: d.scheduledFor ?? null,
    at: d.at,
    status: d.status,
    takenAt: d.takenAt ?? null,
    recordedAt: d.recordedAt ?? null,
    note: d.note ?? null,
    source: d.source,
    reminder: d.reminder?.sentAt
      ? { sentAt: d.reminder.sentAt, push: notification?.delivery?.push?.status ?? null, email: notification?.delivery?.email?.status ?? null }
      : null,
  };
}

async function prescriptionStatuses(schedules) {
  const ids = [...new Set(schedules.map((s) => String(s.prescription)))];
  const found = await Prescription.find({ _id: { $in: ids } }).select('status').lean();
  return new Map(found.map((p) => [String(p._id), p.status]));
}

async function ownSchedule(patientId, id) {
  const s = await MedicationSchedule.findOne({ _id: id, patient: patientId }).lean();
  if (!s) throw errors.notFound('Medication reminder');
  return s;
}

// ----- Creating and changing schedules -----

/**
 * Validates the timing a patient chose and fills in times, repeat, dates and the next dose.
 * `doc` must already hold mode, timezone and reminders.
 */
function applyTiming(doc, input, { freq, issuedAt, durationDays, now }) {
  const today = localDay(now, doc.timezone);
  const issuedDay = localDay(issuedAt, doc.timezone);
  const startDate = input.startDate ?? (today < issuedDay ? issuedDay : today);
  const endDate = courseEndDate(startDate, durationDays);
  const scheduled = doc.mode === 'scheduled';
  const issues = [];
  if (startDate < issuedDay) issues.push({ path: 'startDate', message: 'The start date cannot be before the prescription was issued.' });
  if (startDate > addDays(today, START_AHEAD_DAYS)) issues.push({ path: 'startDate', message: 'Choose a start date within the next 30 days.' });
  if (endDate && endDate < today) issues.push({ path: 'startDate', message: 'With this start date the course has already ended. Check the day you started.' });
  if (scheduled) issues.push(...checkAgainstPrescription(freq, { times: input.times, everyDays: input.everyDays, weekdays: input.weekdays }));
  if (issues.length) throw errors.validation(issues);

  Object.assign(doc, {
    startDate,
    endDate,
    times: scheduled ? [...input.times].sort() : [],
    everyDays: scheduled ? input.everyDays : 1,
    weekdays: scheduled ? input.weekdays : [],
  });
  doc.nextDoseAt = scheduled ? nextDoseAfter(doc, now) : null;
  if (scheduled && !doc.nextDoseAt) {
    doc.status = 'completed';
    doc.statusChangedAt = now;
  }
}

export async function createSchedule(patientId, input, now = new Date()) {
  const p = await Prescription.findOne({ _id: input.prescriptionId, patient: patientId }).lean();
  if (!p) throw errors.notFound('Prescription');
  if (p.status === 'superseded') throw errors.invalidState('Your doctor has updated this prescription. Set up reminders from the latest version.');
  if (p.status !== 'active') throw errors.invalidState('This prescription was cancelled by your doctor, so reminders cannot be set for it.');
  if (!verifyIntegrity(p)) {
    throw errors.conflict('This prescription failed its integrity check. Contact your doctor before relying on it.', 'PRESCRIPTION_INTEGRITY');
  }
  const item = p.items[input.itemIndex];
  if (!item) throw errors.validation([{ path: 'itemIndex', message: 'This prescription has no such medicine.' }]);
  const freq = parseFrequency(item.frequency, { asNeeded: item.asNeeded });
  if (freq.kind === 'one_time') throw errors.invalidState('This medicine is a single dose, so it has no reminders.');

  let replaced = null;
  if (input.replaces) {
    replaced = await ownSchedule(patientId, input.replaces);
    if (!['active', 'paused'].includes(replaced.status)) throw errors.invalidState('The reminders you are replacing have already ended.');
  }

  const doc = {
    patient: patientId,
    prescription: p._id,
    prescriptionChain: p.chainId,
    itemIndex: input.itemIndex,
    medicine: { name: item.name, strength: item.strength, form: item.form, route: item.route },
    instructions: {
      dose: item.dose,
      frequency: item.frequency,
      durationDays: item.durationDays,
      asNeeded: Boolean(item.asNeeded),
      quantity: item.quantity,
      text: item.instructions,
      prescriber: p.attestation.practitionerName,
      referenceCode: p.referenceCode,
      version: p.version,
      issuedAt: p.issuedAt,
    },
    frequency: {
      kind: freq.kind,
      label: freq.label,
      dosesPerDay: freq.dosesPerDay,
      everyDays: freq.everyDays,
      daysPerWeek: freq.daysPerWeek,
      everyHours: freq.everyHours,
    },
    mode: freq.kind === 'as_needed' ? 'as_needed' : 'scheduled',
    timezone: await patientZone(patientId),
    reminders: input.reminders,
    status: 'active',
    statusChangedAt: now,
    confirmedAt: now,
  };
  applyTiming(doc, input, { freq: doc.frequency, issuedAt: p.issuedAt, durationDays: item.durationDays, now });

  let created;
  try {
    created = await MedicationSchedule.create(doc);
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('Reminders are already set up for this medicine.', 'SCHEDULE_EXISTS');
    throw err;
  }
  if (replaced) {
    await MedicationSchedule.updateOne(
      { _id: replaced._id, status: { $in: ['active', 'paused'] } },
      { $set: { status: 'stopped', stoppedReason: 'replaced', statusChangedAt: now, nextDoseAt: null } },
    );
  }
  return serializeSchedule(created.toObject(), p.status);
}

export async function updateSchedule(patientId, id, input, now = new Date()) {
  const s = await ownSchedule(patientId, id);
  if (!['active', 'paused'].includes(s.status)) throw errors.invalidState('Only current reminders can be changed.');
  if (s.pausedReason === 'prescription_updated') {
    throw errors.conflict('Your doctor updated this prescription. Set up reminders from the new version.', 'PRESCRIPTION_UPDATED');
  }
  const next = { ...s, reminders: input.reminders };
  applyTiming(next, input, { freq: s.frequency, issuedAt: s.instructions.issuedAt, durationDays: s.instructions.durationDays, now });
  if (s.status === 'paused') {
    next.nextDoseAt = null;
    next.status = 'paused';
  }
  const updated = await MedicationSchedule.findOneAndUpdate(
    { _id: s._id, status: s.status },
    {
      $set: {
        times: next.times,
        everyDays: next.everyDays,
        weekdays: next.weekdays,
        startDate: next.startDate,
        endDate: next.endDate,
        reminders: next.reminders,
        nextDoseAt: next.nextDoseAt,
        status: next.status,
        statusChangedAt: next.status === s.status ? s.statusChangedAt : now,
        confirmedAt: now,
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw errors.conflict('These reminders were changed at the same time. Please try again.', 'STALE_SCHEDULE');

  // Doses marked early for times that no longer exist are removed.
  const future = await MedicationDose.find({ schedule: s._id, scheduledFor: { $gt: now } }).select('scheduledFor').lean();
  const stale = future.filter((d) => !isSlot(updated, d.scheduledFor)).map((d) => d._id);
  if (stale.length) await MedicationDose.deleteMany({ _id: { $in: stale } });
  return serializeSchedule(updated, (await prescriptionStatuses([updated])).get(String(updated.prescription)) ?? null);
}

export async function changeStatus(patientId, id, action, now = new Date()) {
  const s = await ownSchedule(patientId, id);
  let set;
  if (action === 'pause') {
    if (s.status !== 'active') throw errors.invalidState('Only active reminders can be paused.');
    set = { status: 'paused', pausedReason: 'patient', nextDoseAt: null };
  } else if (action === 'resume') {
    if (s.status !== 'paused') throw errors.invalidState('These reminders are not paused.');
    if (s.pausedReason === 'prescription_updated') {
      throw errors.conflict('Your doctor updated this prescription. Set up reminders from the new version.', 'PRESCRIPTION_UPDATED');
    }
    const p = await Prescription.findById(s.prescription).select('status').lean();
    if (p?.status !== 'active') throw errors.invalidState('This prescription is no longer active, so its reminders cannot be resumed.');
    const nextDoseAt = s.mode === 'scheduled' ? nextDoseAfter(s, now) : null;
    const ended = s.mode === 'scheduled' ? !nextDoseAt : Boolean(s.endDate && s.endDate < localDay(now, s.timezone));
    set = { status: ended ? 'completed' : 'active', pausedReason: null, nextDoseAt };
  } else {
    if (!['active', 'paused'].includes(s.status)) throw errors.invalidState('These reminders have already ended.');
    set = { status: 'stopped', stoppedReason: 'patient', pausedReason: null, nextDoseAt: null };
  }
  const updated = await MedicationSchedule.findOneAndUpdate({ _id: s._id, status: s.status }, { $set: { ...set, statusChangedAt: now } }, { returnDocument: 'after' }).lean();
  if (!updated) throw errors.conflict('These reminders were changed at the same time. Please try again.', 'STALE_SCHEDULE');
  return serializeSchedule(updated, (await prescriptionStatuses([updated])).get(String(updated.prescription)) ?? null);
}

/** Deletes the reminders and their dose history (the prescription itself is not affected). */
export async function deleteSchedule(patientId, id) {
  const s = await ownSchedule(patientId, id);
  await MedicationDose.deleteMany({ schedule: s._id });
  await MedicationSchedule.deleteOne({ _id: s._id });
}

// ----- Reading -----

/** Current medicines: the patient's reminder schedules and the items of their active prescriptions. */
export async function listMedications(patientId, now = new Date()) {
  const [schedules, prescriptions, timezone] = await Promise.all([
    MedicationSchedule.find({ patient: patientId }).sort({ createdAt: -1 }).lean(),
    Prescription.find({ patient: patientId, status: 'active' }).sort({ issuedAt: -1 }).limit(50).lean(),
    patientZone(patientId),
  ]);
  const statuses = await prescriptionStatuses(schedules);
  const byItem = new Map(schedules.map((s) => [`${s.prescription}:${s.itemIndex}`, s]));
  const today = localDay(now, timezone);
  const prescriptionItems = [];
  for (const p of prescriptions) {
    p.items.forEach((item, index) => {
      const schedule = byItem.get(`${p._id}:${index}`);
      const courseEndsOn = courseEndDate(localDay(p.issuedAt, timezone), item.durationDays);
      if (courseEndsOn && courseEndsOn < today && !schedule) return; // finished course, nothing set up
      const freq = parseFrequency(item.frequency, { asNeeded: item.asNeeded });
      prescriptionItems.push({
        prescription: { id: String(p._id), referenceCode: p.referenceCode, version: p.version, prescriber: p.attestation.practitionerName, issuedAt: p.issuedAt },
        itemIndex: index,
        medicine: { name: item.name, strength: item.strength ?? null, form: item.form ?? null, route: item.route ?? null },
        instructions: {
          dose: item.dose,
          frequency: item.frequency,
          durationDays: item.durationDays ?? null,
          asNeeded: Boolean(item.asNeeded),
          quantity: item.quantity ?? null,
          text: item.instructions ?? null,
        },
        frequency: freq,
        courseEndsOn,
        scheduleId: schedule ? String(schedule._id) : null,
        canSetReminders: !schedule && freq.kind !== 'one_time',
      });
    });
  }
  return { timezone, schedules: schedules.map((s) => serializeSchedule(s, statuses.get(String(s.prescription)) ?? null)), prescriptionItems };
}

export async function getSchedule(patientId, id) {
  const s = await ownSchedule(patientId, id);
  return serializeSchedule(s, (await prescriptionStatuses([s])).get(String(s.prescription)) ?? null);
}

/** Today's doses (in the patient's time zone) and the "when needed" medicines. */
export async function todayView(patientId, now = new Date()) {
  const timezone = await patientZone(patientId);
  const today = localDay(now, timezone);
  const schedules = await MedicationSchedule.find({
    patient: patientId,
    status: { $in: ['active', 'completed'] },
    startDate: { $lte: today },
    $or: [{ endDate: null }, { endDate: { $gte: today } }],
  }).lean();

  const slots = [];
  for (const s of schedules.filter((x) => x.mode === 'scheduled')) {
    for (const at of slotsOnDay(s, localDay(now, s.timezone))) slots.push({ s, at });
  }
  const records = slots.length
    ? await MedicationDose.find({ schedule: { $in: schedules.map((s) => s._id) }, scheduledFor: { $in: slots.map((x) => x.at) } }).lean()
    : [];
  const recordFor = new Map(records.map((d) => [`${d.schedule}:${d.scheduledFor.getTime()}`, d]));

  const doses = slots
    .map(({ s, at }) => {
      const d = recordFor.get(`${s._id}:${at.getTime()}`);
      return {
        scheduleId: String(s._id),
        medicine: { name: s.medicine.name, strength: s.medicine.strength ?? null, form: s.medicine.form ?? null },
        dose: s.instructions.dose,
        instructions: s.instructions.text ?? null,
        scheduledFor: at,
        time: localTime(at, s.timezone),
        status: d?.status ?? (at > now ? 'upcoming' : 'due'),
        doseId: d ? String(d._id) : null,
        takenAt: d?.takenAt ?? null,
        note: d?.note ?? null,
        canRecord: at.getTime() - now.getTime() <= EARLY_RECORD_MS,
      };
    })
    .sort((a, b) => a.scheduledFor - b.scheduledFor || a.medicine.name.localeCompare(b.medicine.name));

  const asNeededSchedules = schedules.filter((s) => s.mode === 'as_needed' && s.status === 'active');
  const asNeeded = await Promise.all(
    asNeededSchedules.map(async (s) => {
      const [last, count] = await Promise.all([
        MedicationDose.findOne({ schedule: s._id, status: 'taken' }).sort({ at: -1 }).select('at').lean(),
        MedicationDose.countDocuments({ schedule: s._id, status: 'taken', at: { $gte: new Date(now.getTime() - 24 * 60 * MINUTE), $lte: now } }),
      ]);
      return {
        scheduleId: String(s._id),
        medicine: { name: s.medicine.name, strength: s.medicine.strength ?? null, form: s.medicine.form ?? null },
        dose: s.instructions.dose,
        frequency: s.instructions.frequency,
        instructions: s.instructions.text ?? null,
        lastTakenAt: last?.at ?? null,
        takenLast24h: count,
      };
    }),
  );
  return { date: today, timezone, doses, asNeeded };
}

/** The dose log with filters, the reminder delivery status of each dose, and totals by status. */
export async function doseHistory(patientId, { scheduleId, status, from, to, page, limit }) {
  const timezone = await patientZone(patientId);
  const filter = { patient: objectIdOf(patientId) };
  if (scheduleId) filter.schedule = objectIdOf(scheduleId);
  if (from || to) {
    filter.at = {};
    if (from) filter.at.$gte = DateTime.fromISO(from, { zone: timezone }).startOf('day').toJSDate();
    if (to) filter.at.$lt = DateTime.fromISO(to, { zone: timezone }).plus({ days: 1 }).startOf('day').toJSDate();
  }
  const listFilter = status ? { ...filter, status } : filter;
  const { skip } = toSkipLimit({ page, limit });
  const [items, total, counts] = await Promise.all([
    MedicationDose.find(listFilter).sort({ at: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    MedicationDose.countDocuments(listFilter),
    MedicationDose.aggregate([{ $match: filter }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const [schedules, notifications] = await Promise.all([
    MedicationSchedule.find({ _id: { $in: [...new Set(items.map((d) => String(d.schedule)))] } }).select('medicine instructions.dose').lean(),
    Notification.find({ _id: { $in: items.map((d) => d.reminder?.notificationId).filter(Boolean) } }).select('delivery').lean(),
  ]);
  const scheduleMap = new Map(schedules.map((s) => [String(s._id), s]));
  const notificationMap = new Map(notifications.map((n) => [String(n._id), n]));
  const totals = { taken: 0, skipped: 0, missed: 0, due: 0 };
  for (const c of counts) totals[c._id] = c.n;
  return {
    items: items.map((d) => serializeDose(d, scheduleMap.get(String(d.schedule)), notificationMap.get(String(d.reminder?.notificationId)))),
    meta: { ...paginationMeta({ page, limit }, total), totals, timezone },
  };
}

// ----- Recording doses -----

const fieldError = (path, message) => errors.validation([{ path, message }]);

async function upsertDose(filter, update) {
  try {
    return await MedicationDose.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after' }).lean();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    return MedicationDose.findOneAndUpdate(filter, update, { returnDocument: 'after' }).lean();
  }
}

export async function recordDose(patientId, scheduleId, input, now = new Date()) {
  const s = await ownSchedule(patientId, scheduleId);
  const note = input.note ?? null;
  const nowMs = now.getTime();

  if (s.mode === 'as_needed') {
    if (input.status !== 'taken') throw fieldError('status', 'For “when needed” medicines, record the doses you take.');
    if (s.status !== 'active') throw errors.invalidState('This medicine is no longer being tracked.');
    const takenAt = input.takenAt ?? now;
    if (takenAt.getTime() > nowMs + MINUTE) throw fieldError('takenAt', 'The time taken cannot be in the future.');
    if (takenAt.getTime() < nowMs - AS_NEEDED_BACKDATE_MS) throw fieldError('takenAt', 'Record doses within 3 days of taking them.');
    const dose = await MedicationDose.create({ schedule: s._id, patient: s.patient, at: takenAt, status: 'taken', takenAt, recordedAt: now, note, source: 'patient' });
    return serializeDose(dose.toObject(), s);
  }

  const at = input.scheduledFor;
  if (!at) throw fieldError('scheduledFor', 'Choose which dose you are recording.');
  if (!isSlot(s, at)) throw fieldError('scheduledFor', 'This is not one of your reminder times.');
  if (at.getTime() > nowMs + EARLY_RECORD_MS) throw fieldError('scheduledFor', 'A dose can be recorded from 2 hours before its time.');
  if (at.getTime() < nowMs - LATE_RECORD_MS) throw fieldError('scheduledFor', 'Doses older than 7 days cannot be changed.');
  let takenAt = null;
  if (input.status === 'taken') {
    takenAt = input.takenAt ?? now;
    if (takenAt.getTime() > nowMs + MINUTE) throw fieldError('takenAt', 'The time taken cannot be in the future.');
    if (takenAt.getTime() < at.getTime() - EARLY_RECORD_MS) throw fieldError('takenAt', 'That is more than 2 hours before this dose’s time.');
  }
  const dose = await upsertDose(
    { schedule: s._id, scheduledFor: at },
    {
      $set: { status: input.status, takenAt, recordedAt: now, note },
      $setOnInsert: { patient: s.patient, at, missAt: new Date(at.getTime() + s.reminders.graceMinutes * MINUTE), source: 'patient' },
    },
  );
  return serializeDose(dose, s);
}

/** Undoes what the patient recorded for a dose. */
export async function undoDose(patientId, doseId, now = new Date()) {
  const d = await MedicationDose.findOne({ _id: doseId, patient: patientId }).lean();
  if (!d) throw errors.notFound('Dose');
  if (!d.scheduledFor || d.scheduledFor > now) {
    await MedicationDose.deleteOne({ _id: d._id });
    return null;
  }
  if (d.scheduledFor.getTime() < now.getTime() - LATE_RECORD_MS) throw errors.invalidState('Doses older than 7 days cannot be changed.');
  const status = d.missAt && d.missAt <= now ? 'missed' : 'due';
  const updated = await MedicationDose.findOneAndUpdate(
    { _id: d._id },
    { $set: { status }, $unset: { takenAt: 1, recordedAt: 1, note: 1 } },
    { returnDocument: 'after' },
  ).lean();
  const s = await MedicationSchedule.findById(d.schedule).select('medicine instructions.dose').lean();
  return serializeDose(updated, s);
}

// ----- Background work: reminders and missed doses -----

function channelsFor(s) {
  return [s.reminders.push && 'push', s.reminders.email && 'email'].filter(Boolean);
}

function reminderNotification(s, slot) {
  const extra = s.instructions.text ? ` ${s.instructions.text}` : '';
  return {
    category: 'medication',
    type: 'medication.reminder',
    title: `Time for ${medicineLabel(s)}`,
    body: `${localTime(slot, s.timezone)} dose: ${s.instructions.dose}.${extra} Take it as your prescription says.`,
    link: '/patient/medications',
    sensitive: true,
    preview: { title: 'Reminder', body: 'A scheduled reminder is due. Open the app to see it.' },
    channels: channelsFor(s),
    dedupeKey: `medication:${s._id}:${slot.toISOString()}:due`,
  };
}

function missedNotification(s, slot) {
  return {
    category: 'medication',
    type: 'medication.missed',
    title: `Dose not marked as taken: ${medicineLabel(s)}`,
    body:
      `The ${localTime(slot, s.timezone)} dose was not marked as taken. If you missed it, check the medicine’s leaflet ` +
      'or ask your pharmacist or doctor what to do. Do not change your dose or schedule on your own.',
    link: '/patient/medications',
    sensitive: true,
    preview: { title: 'Reminder', body: 'A reminder was not answered. Open the app to see it.' },
    channels: channelsFor(s),
    dedupeKey: `medication:${s._id}:${slot.toISOString()}:missed`,
  };
}

const remindersAllowed = (s, user) => Boolean(user && s.reminders.enabled && user.notificationPreferences?.medicationReminders !== false);

async function processSchedule(s, now) {
  const slots = [s.nextDoseAt, ...slotsBetween(s, s.nextDoseAt, now)].slice(-MAX_CATCH_UP);
  const user = await User.findById(s.patient).select('notificationPreferences').lean();
  let sent = 0;
  for (const slot of slots) {
    const dose = await upsertDose(
      { schedule: s._id, scheduledFor: slot },
      { $setOnInsert: { patient: s.patient, at: slot, status: 'due', missAt: new Date(slot.getTime() + s.reminders.graceMinutes * MINUTE), source: 'reminder' } },
    );
    // Already answered (e.g. marked as taken early), already reminded, or too late to be useful.
    if (dose.status !== 'due' || dose.reminder?.sentAt || !remindersAllowed(s, user)) continue;
    if (now.getTime() - slot.getTime() > REMINDER_LATE_WINDOW_MS) continue;
    const n = await notify(s.patient, reminderNotification(s, slot));
    await MedicationDose.updateOne({ _id: dose._id }, { $set: { 'reminder.sentAt': now, ...(n ? { 'reminder.notificationId': n._id } : {}) } });
    if (n) sent += 1;
  }
  const next = nextDoseAfter(s, now);
  await MedicationSchedule.updateOne(
    { _id: s._id, status: 'active', nextDoseAt: s.nextDoseAt },
    { $set: next ? { nextDoseAt: next } : { nextDoseAt: null, status: 'completed', statusChangedAt: now } },
  );
  return sent;
}

/** Records due doses and sends their reminders. Safe to run in several workers at once. */
export async function dispatchDueReminders(now = new Date()) {
  const due = await MedicationSchedule.find({ status: 'active', mode: 'scheduled', nextDoseAt: { $ne: null, $lte: now } })
    .sort({ nextDoseAt: 1 })
    .limit(500)
    .lean();
  let sent = 0;
  for (const s of due) {
    try {
      sent += await processSchedule(s, now);
    } catch (err) {
      logger.error({ err, scheduleId: String(s._id) }, 'Medication reminder failed');
    }
  }
  // "When needed" medicines stop being tracked after the prescribed period.
  const ended = await MedicationSchedule.find({ mode: 'as_needed', status: 'active', endDate: { $ne: null, $lt: addDays(localDay(now, 'UTC'), 1) } }).lean();
  for (const s of ended) {
    if (s.endDate < localDay(now, s.timezone)) {
      await MedicationSchedule.updateOne({ _id: s._id, status: 'active' }, { $set: { status: 'completed', statusChangedAt: now } });
    }
  }
  return sent;
}

/** Marks unanswered doses as missed after the grace period and sends the missed-dose notice. */
export async function markMissedDoses(now = new Date()) {
  const candidates = await MedicationDose.find({ status: 'due', missAt: { $lte: now } }).sort({ missAt: 1 }).limit(500).lean();
  if (!candidates.length) return 0;
  const scheduleIds = [...new Set(candidates.map((d) => String(d.schedule)))];
  const schedules = new Map((await MedicationSchedule.find({ _id: { $in: scheduleIds } }).lean()).map((s) => [String(s._id), s]));
  const users = new Map(
    (await User.find({ _id: { $in: [...new Set([...schedules.values()].map((s) => String(s.patient)))] } }).select('notificationPreferences').lean()).map((u) => [String(u._id), u]),
  );
  let alerted = 0;
  for (const d of candidates) {
    const s = schedules.get(String(d.schedule));
    const alert =
      s &&
      ['active', 'completed'].includes(s.status) &&
      s.reminders.missedDoseAlert &&
      remindersAllowed(s, users.get(String(s.patient))) &&
      now.getTime() - d.missAt.getTime() <= MISSED_ALERT_WINDOW_MS;
    try {
      const n = alert ? await notify(s.patient, missedNotification(s, d.scheduledFor)) : null;
      const res = await MedicationDose.updateOne({ _id: d._id, status: 'due' }, { $set: { status: 'missed', ...(n ? { missedNotificationId: n._id } : {}) } });
      if (n && res.modifiedCount) alerted += 1;
    } catch (err) {
      logger.error({ err, doseId: String(d._id) }, 'Missed-dose check failed');
    }
  }
  return alerted;
}

registerPeriodicTask('medications.reminders', () => dispatchDueReminders(), { everyMs: 30_000 });
registerPeriodicTask('medications.missed', () => markMissedDoses(), { everyMs: 60_000 });

// ----- Reacting to prescription and account changes -----

onEvent(EVENTS.PRESCRIPTION_REVOKED, async (prescription) => {
  const affected = await MedicationSchedule.find({ prescriptionChain: prescription.chainId, status: { $in: ['active', 'paused'] } }).lean();
  for (const s of affected) {
    const res = await MedicationSchedule.updateOne(
      { _id: s._id, status: s.status },
      { $set: { status: 'stopped', stoppedReason: 'prescription_revoked', pausedReason: null, statusChangedAt: new Date(), nextDoseAt: null } },
    );
    if (!res.modifiedCount) continue;
    await notify(s.patient, {
      category: 'medication',
      type: 'medication.stopped',
      title: 'Medicine reminders stopped',
      body: `Reminders for ${medicineLabel(s)} stopped because your doctor cancelled prescription ${s.instructions.referenceCode}. Contact your doctor if you have questions.`,
      link: '/patient/medications',
      sensitive: true,
      channels: [],
      dedupeKey: `medication:${s._id}:revoked`,
    });
  }
});

onEvent(EVENTS.PRESCRIPTION_AMENDED, async ({ previous, current }) => {
  const affected = await MedicationSchedule.find({ prescription: previous._id, status: { $in: ['active', 'paused'] } }).lean();
  for (const s of affected) {
    const res = await MedicationSchedule.updateOne(
      { _id: s._id, status: s.status },
      { $set: { status: 'paused', pausedReason: 'prescription_updated', statusChangedAt: new Date(), nextDoseAt: null } },
    );
    if (!res.modifiedCount) continue;
    await notify(s.patient, {
      category: 'medication',
      type: 'medication.review',
      title: 'Review your medicine reminders',
      body:
        `Your doctor updated prescription ${s.instructions.referenceCode} (now version ${current.version}). ` +
        `Reminders for ${medicineLabel(s)} are paused until you set them up from the new version.`,
      link: '/patient/medications',
      sensitive: true,
      channels: [],
      dedupeKey: `medication:${s._id}:amended:${current._id}`,
    });
  }
});

onEvent(EVENTS.USER_TIMEZONE_CHANGED, async ({ userId, timezone }) => {
  const now = new Date();
  const schedules = await MedicationSchedule.find({ patient: userId, status: { $in: ['active', 'paused'] }, timezone: { $ne: timezone } }).lean();
  for (const s of schedules) {
    const moved = { ...s, timezone };
    const nextDoseAt = s.status === 'active' && s.mode === 'scheduled' ? nextDoseAfter(moved, now) : s.nextDoseAt ?? null;
    await MedicationSchedule.updateOne({ _id: s._id }, { $set: { timezone, nextDoseAt } });
  }
});
