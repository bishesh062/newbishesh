import mongoose from 'mongoose';
import { DateTime } from 'luxon';
import { Appointment, ACTIVE_STATUSES } from './appointment.model.js';
import { computeSlots } from './slots.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { User } from '../users/user.model.js';
import { SymptomAssessment } from '../symptoms/symptomAssessment.model.js';
import { grantConsent } from '../consents/consents.service.js';
import { notify } from '../notifications/notifications.service.js';
import { cancelJobs, enqueue, registerJobHandler, registerPeriodicTask } from '../jobs/queue.js';
import { errors } from '../../common/errors.js';
import { VERIFICATION_STATUS } from '../../common/permissions.js';
import { paginate } from '../../common/utils/pagination.js';
import { referenceCode } from '../../common/utils/crypto.js';
import { fromMinor } from '../../common/utils/money.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

/** Consent given at booking covers this appointment plus 30 days of follow-up. */
const BOOKING_CONSENT_DAYS = 30;
const SHARE_SCOPES = ['profile', 'records', 'prescriptions', 'assessments', 'consultations'];

const when = (date) => DateTime.fromJSDate(date, { zone: env.DEFAULT_TIMEZONE }).toFormat("ccc d LLL yyyy, h:mm a");

// ----- Serialisation -----

/**
 * viewer: 'patient' | 'doctor' | 'organization'. Organisation staff see scheduling information
 * only — never the reason for the visit or linked health information.
 */
export function serializeAppointment(a, viewer) {
  const profile = a.practitionerProfile?._id ? a.practitionerProfile : null;
  const patient = a.patient?._id ? a.patient : null;
  const org = a.organization?._id ? a.organization : null;
  const base = {
    id: String(a._id),
    referenceCode: a.referenceCode,
    startAt: a.startAt,
    endAt: a.endAt,
    timezone: a.timezone,
    mode: a.mode,
    status: a.status,
    fee: a.feeMinor != null ? fromMinor(a.feeMinor) : null,
    doctor: profile
      ? { profileId: String(profile._id), displayName: profile.displayName, title: profile.title ?? null, specialization: profile.specialization, photoUrl: profile.photo ? `/api/files/${profile.photo}` : null }
      : { profileId: String(a.practitionerProfile) },
    organization: org ? { id: String(org._id), name: org.name, district: org.address?.district ?? null, municipality: org.address?.municipality ?? null } : a.organization ? { id: String(a.organization) } : null,
    patient: patient ? { id: String(patient._id), name: patient.name } : { id: String(a.patient) },
    cancellation: a.cancellation?.at ? { role: a.cancellation.role, reason: a.cancellation.reason ?? null, at: a.cancellation.at } : null,
    confirmedAt: a.confirmedAt ?? null,
    completedAt: a.completedAt ?? null,
    createdAt: a.createdAt,
    isDemoData: Boolean(a.isSeedData),
  };
  if (viewer === 'organization') return base;
  return {
    ...base,
    reason: a.reason ?? null,
    meetingDetails: a.status === 'confirmed' || a.status === 'completed' ? (a.meetingDetails ?? null) : null,
    symptomAssessmentId: a.symptomAssessment ? String(a.symptomAssessment) : null,
    sharedHealthInformation: Boolean(a.consent),
    ...(viewer === 'doctor' && patient ? { patient: { id: String(patient._id), name: patient.name, phone: patient.phone ?? null } } : {}),
  };
}

const populateAll = [
  { path: 'practitionerProfile', select: 'displayName title specialization photo' },
  { path: 'patient', select: 'name phone' },
  { path: 'organization', select: 'name address.district address.municipality' },
];

// ----- Booking -----

export async function getSlotsForDoctor(profileId, range) {
  if (!mongoose.isValidObjectId(profileId)) throw errors.notFound('Doctor');
  const profile = await PractitionerProfile.findOne({ _id: profileId, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!profile) throw errors.notFound('Doctor');
  const user = await User.findById(profile.user).select('status').lean();
  if (user?.status !== 'active') throw errors.notFound('Doctor');
  return computeSlots(profile, range);
}

export async function bookAppointment(patientId, { practitionerProfileId, startAt, mode, reason, symptomAssessmentId, shareHealthInformation }) {
  const profile = await PractitionerProfile.findOne({ _id: practitionerProfileId, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!profile) throw errors.notFound('Doctor');
  if (String(profile.user) === String(patientId)) throw errors.badRequest('You cannot book an appointment with yourself.');
  const doctorUser = await User.findById(profile.user).select('status').lean();
  if (doctorUser?.status !== 'active') throw errors.notFound('Doctor');

  // The requested time must be one of the slots we would offer right now.
  const zone = env.DEFAULT_TIMEZONE;
  const day = DateTime.fromJSDate(startAt, { zone }).toISODate();
  const slots = await computeSlots(profile, { from: day, to: day });
  const slot = slots.find((s) => new Date(s.startAt).getTime() === startAt.getTime() && s.mode === mode);
  if (!slot) throw errors.conflict('This time is no longer available. Please choose another slot.', 'SLOT_UNAVAILABLE');

  if (symptomAssessmentId && !(await SymptomAssessment.exists({ _id: symptomAssessmentId, user: patientId }))) {
    throw errors.validation([{ path: 'symptomAssessmentId', message: 'Assessment not found' }]);
  }

  let appointment;
  try {
    appointment = await Appointment.create({
      referenceCode: referenceCode('APT'),
      patient: patientId,
      practitioner: profile.user,
      practitionerProfile: profile._id,
      organization: slot.organization?.id,
      startAt: new Date(slot.startAt),
      endAt: new Date(slot.endAt),
      timezone: zone,
      mode,
      reason,
      symptomAssessment: symptomAssessmentId,
      feeMinor: profile.consultationFeeMinor,
      history: [{ status: 'pending', by: patientId }],
    });
  } catch (err) {
    if (err?.code === 11000) {
      const patientClash = String(err.message).includes('patient');
      throw errors.conflict(
        patientClash ? 'You already have an appointment at this time.' : 'Someone has just booked this time. Please choose another slot.',
        patientClash ? 'PATIENT_DOUBLE_BOOKED' : 'SLOT_TAKEN',
      );
    }
    throw err;
  }

  if (shareHealthInformation) {
    const consent = await grantConsent(patientId, {
      practitionerProfileId: profile._id,
      scopes: SHARE_SCOPES,
      expiresAt: new Date(appointment.endAt.getTime() + BOOKING_CONSENT_DAYS * 86_400_000),
      appointmentId: appointment._id,
    });
    appointment.consent = consent._id;
    await appointment.save();
  }

  await scheduleReminders(appointment);
  const patient = await User.findById(patientId).select('name').lean();
  await notify(profile.user, {
    category: 'appointment',
    type: 'appointment.requested',
    title: 'New appointment request',
    body: `${patient?.name ?? 'A patient'} requested ${when(appointment.startAt)}. Please confirm or decline.`,
    link: `/doctor/appointments/${appointment._id}`,
    sensitive: true,
  });
  return getAppointmentDoc(appointment._id);
}

async function getAppointmentDoc(id) {
  return Appointment.findById(id).populate(populateAll).lean();
}

// ----- Reading -----

/** Loads an appointment the user takes part in, and says in which role. */
export async function getForParticipant(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Appointment');
  const a = await getAppointmentDoc(id);
  if (!a) throw errors.notFound('Appointment');
  const patientId = String(a.patient?._id ?? a.patient);
  if (patientId === String(userId)) return { appointment: a, viewer: 'patient' };
  if (String(a.practitioner) === String(userId)) return { appointment: a, viewer: 'doctor' };
  throw errors.notFound('Appointment');
}

export async function listForPatient(patientId, { scope = 'upcoming', page, limit }) {
  const now = new Date();
  const filter = { patient: patientId };
  let sort;
  if (scope === 'upcoming') {
    Object.assign(filter, { status: { $in: ACTIVE_STATUSES }, endAt: { $gte: now } });
    sort = { startAt: 1 };
  } else {
    filter.$or = [{ status: { $nin: ACTIVE_STATUSES } }, { endAt: { $lt: now } }];
    sort = { startAt: -1 };
  }
  const { items, meta } = await paginate(Appointment, filter, { page, limit, sort, populate: populateAll });
  return { items: items.map((a) => serializeAppointment(a, 'patient')), meta };
}

export async function listForDoctor(doctorId, { from, to, status, page, limit }) {
  const filter = { practitioner: doctorId };
  if (status) filter.status = status;
  if (from || to) {
    filter.startAt = {};
    if (from) filter.startAt.$gte = DateTime.fromISO(from, { zone: env.DEFAULT_TIMEZONE }).startOf('day').toJSDate();
    if (to) filter.startAt.$lte = DateTime.fromISO(to, { zone: env.DEFAULT_TIMEZONE }).endOf('day').toJSDate();
  }
  const { items, meta } = await paginate(Appointment, filter, { page, limit, sort: { startAt: 1 }, populate: populateAll });
  return { items: items.map((a) => serializeAppointment(a, 'doctor')), meta };
}

export async function listForOrganization(orgId, { from, to, status, page, limit }) {
  const filter = { organization: orgId };
  if (status) filter.status = status;
  const zone = env.DEFAULT_TIMEZONE;
  filter.startAt = {
    $gte: (from ? DateTime.fromISO(from, { zone }) : DateTime.now().setZone(zone)).startOf('day').toJSDate(),
    ...(to ? { $lte: DateTime.fromISO(to, { zone }).endOf('day').toJSDate() } : {}),
  };
  const { items, meta } = await paginate(Appointment, filter, { page, limit, sort: { startAt: 1 }, populate: populateAll });
  return { items: items.map((a) => serializeAppointment(a, 'organization')), meta };
}

// ----- Status changes -----

const TRANSITIONS = {
  // action: { from: [...], to, who: [...], timing }
  confirm: { from: ['pending'], to: 'confirmed', who: ['doctor'] },
  cancel: { from: ['pending', 'confirmed'], to: 'cancelled', who: ['doctor', 'patient'] },
  complete: { from: ['confirmed'], to: 'completed', who: ['doctor'], afterStart: true },
  no_show: { from: ['confirmed'], to: 'no_show', who: ['doctor'], afterStart: true },
};

export async function changeStatus(userId, id, action, { reason, meetingDetails } = {}) {
  const rule = TRANSITIONS[action];
  if (!rule) throw errors.badRequest('Unknown action');
  const { appointment: current, viewer } = await getForParticipant(userId, id);
  if (!rule.who.includes(viewer)) throw errors.forbidden('You cannot do this for this appointment.');
  if (!rule.from.includes(current.status)) throw errors.invalidState(`A ${current.status.replace('_', ' ')} appointment cannot be changed this way.`);
  if (rule.afterStart && Date.now() < current.startAt.getTime()) throw errors.invalidState('This can only be recorded after the appointment has started.');
  if (action === 'cancel' && viewer === 'patient' && Date.now() >= current.startAt.getTime()) {
    throw errors.invalidState('This appointment has already started.');
  }
  if (action === 'cancel' && viewer === 'doctor' && !reason) {
    throw errors.validation([{ path: 'reason', message: 'Please give the patient a reason.' }]);
  }

  const set = { status: rule.to };
  if (rule.to === 'confirmed') {
    set.confirmedAt = new Date();
    if (meetingDetails) set.meetingDetails = meetingDetails;
  }
  if (rule.to === 'completed') set.completedAt = new Date();
  if (rule.to === 'cancelled') {
    set.slotHeld = false;
    set.cancellation = { by: userId, role: viewer, reason, at: new Date() };
  }
  // Conditional update: a concurrent change (e.g. both sides cancelling) cannot apply twice.
  const updated = await Appointment.findOneAndUpdate(
    { _id: id, status: current.status },
    { $set: set, $push: { history: { status: rule.to, by: userId, at: new Date() } } },
    { returnDocument: 'after' },
  );
  if (!updated) throw errors.conflict('The appointment was changed by someone else. Please refresh.', 'STALE_APPOINTMENT');

  if (rule.to === 'cancelled') await cancelJobs(`appointment:${id}:`);
  await notifyStatusChange(updated, viewer, rule.to);
  return getAppointmentDoc(id);
}

async function notifyStatusChange(a, actor, status) {
  const time = when(a.startAt);
  if (status === 'confirmed') {
    await notify(a.patient, { category: 'appointment', type: 'appointment.confirmed', title: 'Appointment confirmed', body: `Your appointment on ${time} is confirmed.`, link: `/patient/appointments/${a._id}`, sensitive: true });
  } else if (status === 'cancelled') {
    const recipient = actor === 'patient' ? a.practitioner : a.patient;
    const link = actor === 'patient' ? `/doctor/appointments/${a._id}` : `/patient/appointments/${a._id}`;
    await notify(recipient, {
      category: 'appointment',
      type: 'appointment.cancelled',
      title: 'Appointment cancelled',
      body: `The appointment on ${time} was cancelled${a.cancellation?.reason ? `: ${a.cancellation.reason}` : '.'}`,
      link,
      sensitive: true,
    });
  }
}

// ----- Reminders and housekeeping -----

async function scheduleReminders(appointment) {
  const startMs = appointment.startAt.getTime();
  for (const [kind, before] of [['24h', 24 * 3600_000], ['1h', 3600_000]]) {
    const runAt = new Date(startMs - before);
    if (runAt.getTime() <= Date.now()) continue;
    await enqueue('appointment.reminder', { appointmentId: String(appointment._id), kind }, { runAt, dedupeKey: `appointment:${appointment._id}:reminder:${kind}` });
  }
}

registerJobHandler('appointment.reminder', async ({ appointmentId, kind }) => {
  const a = await Appointment.findById(appointmentId).lean();
  if (!a || !ACTIVE_STATUSES.includes(a.status)) return;
  await notify(a.patient, {
    category: 'appointment',
    type: 'appointment.reminder',
    title: kind === '1h' ? 'Your appointment starts in about an hour' : 'Appointment reminder',
    body: `Your appointment is on ${when(a.startAt)}.${a.status === 'pending' ? ' The doctor has not confirmed it yet.' : ''}`,
    link: `/patient/appointments/${a._id}`,
    sensitive: true,
    dedupeKey: `appointment:${a._id}:reminder:${kind}`,
  });
});

/** Requests the doctor never confirmed are cancelled once their start time passes. */
export async function expireUnconfirmed(now = new Date()) {
  const stale = await Appointment.find({ status: 'pending', startAt: { $lte: now } }).limit(200).lean();
  for (const a of stale) {
    const updated = await Appointment.findOneAndUpdate(
      { _id: a._id, status: 'pending' },
      {
        $set: { status: 'cancelled', slotHeld: false, cancellation: { role: 'system', reason: 'The doctor did not confirm the request before the appointment time.', at: now } },
        $push: { history: { status: 'cancelled', at: now } },
      },
      { returnDocument: 'after' },
    );
    if (updated) {
      await notify(a.patient, {
        category: 'appointment',
        type: 'appointment.expired',
        title: 'Appointment request expired',
        body: `Your request for ${when(a.startAt)} was not confirmed in time. Please book another time.`,
        link: `/patient/appointments/${a._id}`,
        sensitive: true,
      }).catch((err) => logger.error({ err }, 'Failed to notify about expired appointment'));
    }
  }
  return stale.length;
}

registerPeriodicTask('appointments.expire-unconfirmed', () => expireUnconfirmed(), { everyMs: 5 * 60_000 });
