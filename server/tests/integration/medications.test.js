import { beforeEach, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { createDoctor, createUser, getApp, login, resetDatabase, runJobs } from '../helpers.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { Prescription } from '../../src/modules/prescriptions/prescription.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { MedicationDose, MedicationSchedule } from '../../src/modules/medications/medication.model.js';
import { dispatchDueReminders, markMissedDoses } from '../../src/modules/medications/medications.service.js';
import { memoryOutbox } from '../../src/modules/notifications/providers/email.provider.js';

const ZONE = 'Asia/Kathmandu';
const MINUTE = 60_000;
const at = (date, minutes) => new Date(new Date(date).getTime() + minutes * MINUTE);
/** "HH:mm" in Nepal, `minutes` from now. */
const clock = (minutes) => DateTime.now().setZone(ZONE).plus({ minutes }).toFormat('HH:mm');

async function setup({ items } = {}) {
  const patientUser = await createUser({ roles: ['patient'], name: 'Synthetic Patient' });
  const doctor = await createDoctor({ name: 'Synthetic Doctor' });
  const start = new Date(Date.now() - 10 * MINUTE);
  const appointment = await Appointment.create({
    referenceCode: `APT-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
    patient: patientUser._id,
    practitioner: doctor.user._id,
    practitionerProfile: doctor.profile._id,
    startAt: start,
    endAt: new Date(start.getTime() + 30 * MINUTE),
    timezone: ZONE,
    mode: 'in_person',
    status: 'confirmed',
  });
  const d = await login(doctor.user.email);
  const p = await login(patientUser.email);
  const rx = await d.post(`/api/appointments/${appointment._id}/prescriptions`).send({
    items: items ?? [
      { name: 'Amoxicillin', strength: '500 mg', form: 'capsule', dose: '1 capsule', frequency: 'twice daily', durationDays: 5, instructions: 'After food.' },
      { name: 'Paracetamol', strength: '500 mg', form: 'tablet', dose: '1 tablet', frequency: 'every 6 hours when needed', asNeeded: true, durationDays: 3 },
      { name: 'Ondansetron', strength: '4 mg', dose: '1 tablet', frequency: 'stat', durationDays: 1 },
    ],
    attest: true,
  });
  expect(rx.status).toBe(201);
  return { patientUser, p, d, prescription: rx.body.data };
}

const twiceDaily = (prescriptionId, over = {}) => ({
  prescriptionId,
  itemIndex: 0,
  times: [clock(60), clock(60 + 12 * 60)],
  reminders: { email: true },
  confirmInstructions: true,
  ...over,
});

describe('Medication reminders', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('lists prescription medicines and creates reminders only when the times follow the prescription', async () => {
    const { p, prescription } = await setup();
    const list = (await p.get('/api/medications')).body.data;
    expect(list.timezone).toBe(ZONE);
    expect(list.prescriptionItems.map((i) => [i.medicine.name, i.frequency.kind, i.canSetReminders])).toEqual([
      ['Amoxicillin', 'daily', true],
      ['Paracetamol', 'as_needed', true],
      ['Ondansetron', 'one_time', false],
    ]);
    expect(list.prescriptionItems[0].frequency).toMatchObject({ dosesPerDay: 2, suggestedTimes: ['08:00', '20:00'] });

    const one = await p.post('/api/medications').send(twiceDaily(prescription.id, { times: ['08:00'] }));
    expect(one.status).toBe(400);
    expect(one.body.error.details[0]).toMatchObject({ path: 'times', message: expect.stringContaining('choose 2 reminder times') });
    const close = await p.post('/api/medications').send(twiceDaily(prescription.id, { times: ['08:00', '09:00'] }));
    expect(close.body.error.details[0].message).toBe('Reminder times must be at least 2 hours apart.');
    const unconfirmed = await p.post('/api/medications').send(twiceDaily(prescription.id, { confirmInstructions: false }));
    expect(unconfirmed.body.error.details[0]).toMatchObject({ path: 'confirmInstructions' });
    const stat = await p.post('/api/medications').send(twiceDaily(prescription.id, { itemIndex: 2, times: ['08:00'] }));
    expect(stat.status).toBe(409);

    const created = await p.post('/api/medications').send(twiceDaily(prescription.id));
    expect(created.status).toBe(201);
    const s = created.body.data;
    expect(s).toMatchObject({
      status: 'active',
      mode: 'scheduled',
      medicine: { name: 'Amoxicillin', strength: '500 mg' },
      instructions: { dose: '1 capsule', frequency: 'twice daily', durationDays: 5, text: 'After food.' },
      prescription: { id: prescription.id, version: 1, prescriber: 'Dr. Synthetic Doctor', status: 'active' },
      frequency: { kind: 'daily', dosesPerDay: 2 },
      timezone: ZONE,
    });
    const today = DateTime.now().setZone(ZONE);
    expect(s.startDate).toBe(today.toISODate());
    expect(s.endDate).toBe(today.plus({ days: 4 }).toISODate());
    const next = new Date(s.nextDoseAt).getTime() - Date.now();
    expect(next).toBeGreaterThan(55 * MINUTE);
    expect(next).toBeLessThan(61 * MINUTE);

    expect((await p.post('/api/medications').send(twiceDaily(prescription.id))).body.error.code).toBe('SCHEDULE_EXISTS');

    // Other people cannot see or use it.
    const other = await login((await createUser({ roles: ['patient'] })).email);
    expect((await other.get(`/api/medications/${s.id}`)).status).toBe(404);
    expect((await other.post('/api/medications').send(twiceDaily(prescription.id))).status).toBe(404);
    expect((await other.get('/api/medications')).body.data.schedules).toEqual([]);
    const doctor = await login((await createDoctor()).user.email);
    expect((await doctor.get('/api/medications')).body.error.code).toBe('ROLE_REQUIRED');
  });

  it('sends each reminder once, keeps email and push previews generic, and flags missed doses safely', async () => {
    const { p, patientUser, prescription } = await setup();
    const s = (await p.post('/api/medications').send(twiceDaily(prescription.id))).body.data;
    const slot = new Date(s.nextDoseAt);

    expect(await dispatchDueReminders(at(slot, -1))).toBe(0); // not due yet
    expect(await dispatchDueReminders(at(slot, 1))).toBe(1);
    expect(await dispatchDueReminders(at(slot, 2))).toBe(0); // no duplicates

    const reminder = await Notification.findOne({ recipient: patientUser._id, type: 'medication.reminder' }).lean();
    expect(reminder.title).toBe('Time for Amoxicillin 500 mg');
    expect(reminder.body).toContain('1 capsule');
    expect(reminder.body).toContain('After food.');
    await runJobs();
    const emails = memoryOutbox.filter((m) => m.to === patientUser.email);
    expect(emails.map((m) => m.subject)).toEqual(['You have a new prescription update', 'Reminder']);
    expect(emails.map((m) => `${m.subject} ${m.text} ${m.html}`).join(' ')).not.toMatch(/Amoxicillin|capsule/i);

    const schedule = await MedicationSchedule.findById(s.id).lean();
    expect(schedule.nextDoseAt.getTime() - slot.getTime()).toBe(12 * 60 * MINUTE);

    // Unanswered past the 60-minute grace period: marked missed with a safe notice.
    expect(await markMissedDoses(at(slot, 59))).toBe(0);
    expect(await markMissedDoses(at(slot, 61))).toBe(1);
    const missed = await Notification.findOne({ recipient: patientUser._id, type: 'medication.missed' }).lean();
    expect(missed.body).toContain('ask your pharmacist or doctor');
    expect(missed.body).toContain('Do not change your dose or schedule on your own');
    expect(missed.body).not.toMatch(/double|extra dose|take two/i);
    expect(await MedicationDose.findOne({ schedule: s.id, scheduledFor: slot }).lean()).toMatchObject({ status: 'missed', source: 'reminder' });

    // A reminder that would arrive more than 30 minutes late is recorded but not sent.
    const second = new Date(schedule.nextDoseAt);
    expect(await dispatchDueReminders(at(second, 45))).toBe(0);
    expect(await MedicationDose.findOne({ schedule: s.id, scheduledFor: second }).lean()).toMatchObject({ status: 'due' });
    expect(await Notification.countDocuments({ recipient: patientUser._id, type: 'medication.reminder' })).toBe(1);
  });

  it('records doses, skips the reminder for a dose already taken, and shows today and the history', async () => {
    const { p, patientUser, prescription } = await setup();
    const s = (await p.post('/api/medications').send(twiceDaily(prescription.id))).body.data;
    const slot = new Date(s.nextDoseAt);

    const today = (await p.get('/api/medications/today')).body.data;
    const upcoming = today.doses.find((d) => d.scheduledFor === slot.toISOString());
    expect(upcoming).toMatchObject({ status: 'upcoming', medicine: { name: 'Amoxicillin' }, dose: '1 capsule', canRecord: true });

    expect((await p.post(`/api/medications/${s.id}/doses`).send({ status: 'taken', scheduledFor: at(slot, 7).toISOString() })).body.error.details[0].message).toBe(
      'This is not one of your reminder times.',
    );
    const later = at(slot, 12 * 60).toISOString();
    expect((await p.post(`/api/medications/${s.id}/doses`).send({ status: 'taken', scheduledFor: later })).body.error.details[0].message).toBe(
      'A dose can be recorded from 2 hours before its time.',
    );
    const taken = await p.post(`/api/medications/${s.id}/doses`).send({ status: 'taken', scheduledFor: slot.toISOString(), note: 'With breakfast' });
    expect(taken.status).toBe(201);
    expect(taken.body.data).toMatchObject({ status: 'taken', source: 'patient', note: 'With breakfast' });

    expect(await dispatchDueReminders(at(slot, 1))).toBe(0);
    expect(await Notification.countDocuments({ recipient: patientUser._id, type: 'medication.reminder' })).toBe(0);

    const history = await p.get(`/api/medications/doses?scheduleId=${s.id}`);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.meta.totals).toEqual({ taken: 1, skipped: 0, missed: 0, due: 0 });

    // Undo removes a record whose time has not come yet.
    expect((await p.delete(`/api/medications/doses/${taken.body.data.id}`)).status).toBe(200);
    expect(await MedicationDose.countDocuments({ schedule: s.id })).toBe(0);
    const other = await login((await createUser({ roles: ['patient'] })).email);
    const again = await p.post(`/api/medications/${s.id}/doses`).send({ status: 'skipped', scheduledFor: slot.toISOString() });
    expect((await other.delete(`/api/medications/doses/${again.body.data.id}`)).status).toBe(404);
  });

  it('tracks "when needed" medicines without timed reminders', async () => {
    const { p, prescription } = await setup();
    const res = await p.post('/api/medications').send({ prescriptionId: prescription.id, itemIndex: 1, times: ['08:00'], confirmInstructions: true });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ mode: 'as_needed', times: [], nextDoseAt: null, frequency: { kind: 'as_needed' } });
    const id = res.body.data.id;
    expect((await p.post(`/api/medications/${id}/doses`).send({ status: 'skipped' })).status).toBe(400);
    expect((await p.post(`/api/medications/${id}/doses`).send({ status: 'taken' })).status).toBe(201);
    const today = (await p.get('/api/medications/today')).body.data;
    expect(today.asNeeded).toEqual([expect.objectContaining({ scheduleId: id, takenLast24h: 1 })]);
    expect(today.doses.filter((d) => d.scheduleId === id)).toEqual([]);
  });

  it('pauses reminders when the doctor changes the prescription and stops them when it is cancelled', async () => {
    const { p, d, patientUser, prescription } = await setup();
    const s = (await p.post('/api/medications').send(twiceDaily(prescription.id))).body.data;

    const amended = await d.post(`/api/prescriptions/${prescription.id}/amend`).send({
      items: [{ name: 'Amoxicillin', strength: '500 mg', dose: '1 capsule', frequency: 'three times daily', durationDays: 7 }],
      reason: 'Longer course',
      attest: true,
    });
    expect(amended.status).toBe(201);
    const paused = (await p.get(`/api/medications/${s.id}`)).body.data;
    expect(paused).toMatchObject({ status: 'paused', pausedReason: 'prescription_updated', nextDoseAt: null, prescription: { status: 'superseded' } });
    expect((await p.post(`/api/medications/${s.id}/resume`)).body.error.code).toBe('PRESCRIPTION_UPDATED');
    expect(await Notification.findOne({ recipient: patientUser._id, type: 'medication.review' }).lean()).toBeTruthy();
    expect((await p.post('/api/medications').send(twiceDaily(prescription.id))).status).toBe(409); // old version

    const v2 = amended.body.data.id;
    const replacement = await p.post('/api/medications').send({
      prescriptionId: v2,
      itemIndex: 0,
      times: ['08:00', '14:00', '20:00'],
      replaces: s.id,
      confirmInstructions: true,
    });
    expect(replacement.status).toBe(201);
    expect((await p.get(`/api/medications/${s.id}`)).body.data).toMatchObject({ status: 'stopped', stoppedReason: 'replaced' });

    expect((await d.post(`/api/prescriptions/${v2}/revoke`).send({ reason: 'Allergic reaction reported' })).status).toBe(200);
    expect((await p.get(`/api/medications/${replacement.body.data.id}`)).body.data).toMatchObject({ status: 'stopped', stoppedReason: 'prescription_revoked', nextDoseAt: null });
    expect(await Notification.findOne({ recipient: patientUser._id, type: 'medication.stopped' }).lean()).toBeTruthy();
  });

  it('pauses, resumes, edits, follows the account time zone and refuses a tampered prescription', async () => {
    const { p, prescription } = await setup();
    const s = (await p.post('/api/medications').send(twiceDaily(prescription.id))).body.data;

    expect((await p.post(`/api/medications/${s.id}/pause`)).body.data).toMatchObject({ status: 'paused', pausedReason: 'patient', nextDoseAt: null });
    const resumed = (await p.post(`/api/medications/${s.id}/resume`)).body.data;
    expect(resumed.status).toBe('active');
    expect(resumed.nextDoseAt).toBe(s.nextDoseAt);

    const edited = await p.put(`/api/medications/${s.id}`).send({ times: ['07:00', '19:00'], reminders: { push: false }, confirmInstructions: true });
    expect(edited.body.data).toMatchObject({ times: ['07:00', '19:00'], reminders: { push: false, email: false, missedDoseAlert: true } });

    await p.patch('/api/me').send({ timezone: 'Asia/Kolkata' });
    const moved = (await p.get(`/api/medications/${s.id}`)).body.data;
    expect(moved.timezone).toBe('Asia/Kolkata');
    expect(DateTime.fromISO(moved.nextDoseAt).setZone('Asia/Kolkata').toFormat('HH:mm')).toMatch(/^(07|19):00$/);

    expect((await p.post(`/api/medications/${s.id}/stop`)).body.data).toMatchObject({ status: 'stopped', stoppedReason: 'patient' });
    expect((await p.put(`/api/medications/${s.id}`).send({ times: ['07:00', '19:00'], confirmInstructions: true })).status).toBe(409);
    expect((await p.delete(`/api/medications/${s.id}`)).status).toBe(204);

    await Prescription.updateOne({ _id: prescription.id }, { $set: { 'items.0.dose': '2 capsules' } });
    expect((await p.post('/api/medications').send(twiceDaily(prescription.id))).body.error.code).toBe('PRESCRIPTION_INTEGRITY');
  });
});
