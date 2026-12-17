import { beforeEach, describe, expect, it } from 'vitest';
import { addMember, createDoctor, createOrganization, createUser, getApp, login, resetDatabase, runJobs } from '../helpers.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { Job } from '../../src/modules/jobs/job.model.js';
import { DoctorAffiliation } from '../../src/modules/affiliations/affiliation.model.js';
import { expireUnconfirmed } from '../../src/modules/appointments/appointments.service.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';

const everyDay = (extra = {}) => Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, startTime: '06:00', endTime: '22:00', slotMinutes: 30, mode: 'in_person', ...extra }));

async function doctorWithSlots(extra) {
  const { user, profile } = await createDoctor();
  const s = await login(user.email);
  const res = await s.put('/api/doctors/me/availability').send({ availability: everyDay(extra) });
  expect(res.status).toBe(200);
  return { user, profile, s };
}

async function firstSlot(session, profileId) {
  const res = await session.get(`/api/doctors/${profileId}/slots`);
  expect(res.status).toBe(200);
  expect(res.body.data.length).toBeGreaterThan(0);
  return res.body.data;
}

describe('Appointments', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('books, confirms, reminds and cancels; cancelling frees the slot', async () => {
    const { profile, s: doctor } = await doctorWithSlots();
    const patient = await createUser({ roles: ['patient'], name: 'Sita Patient' });
    const p = await login(patient.email);
    const slots = await firstSlot(p, profile._id);
    for (const slot of slots) expect(new Date(slot.startAt).getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);

    const book = await p.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slots[0].startAt, mode: 'in_person', reason: 'Cough for a week' });
    expect(book.status).toBe(201);
    expect(book.body.data).toMatchObject({ status: 'pending', fee: 500, reason: 'Cough for a week' });
    const id = book.body.data.id;

    // The slot disappears from the public list.
    const after = await p.get(`/api/doctors/${profile._id}/slots`);
    expect(after.body.data.some((x) => x.startAt === slots[0].startAt)).toBe(false);

    // Doctor is notified, sees the request, confirms.
    expect(await Notification.countDocuments({ type: 'appointment.requested' })).toBe(1);
    const list = await doctor.get('/api/doctors/me/appointments');
    expect(list.body.data[0]).toMatchObject({ id, reason: 'Cough for a week', patient: { name: 'Sita Patient' } });
    expect((await p.post(`/api/appointments/${id}/confirm`)).status).toBe(403);
    const confirm = await doctor.post(`/api/appointments/${id}/confirm`).send({ meetingDetails: 'Room 4' });
    expect(confirm.body.data.status).toBe('confirmed');
    expect((await doctor.post(`/api/appointments/${id}/complete`)).status).toBe(409); // not started yet

    // Reminder jobs exist and are cancelled with the appointment.
    const reminders = await Job.find({ dedupeKey: new RegExp(`^appointment:${id}:reminder`) }).lean();
    expect(reminders.length).toBeGreaterThan(0);
    const cancel = await p.post(`/api/appointments/${id}/cancel`).send({ reason: 'Feeling better' });
    expect(cancel.body.data.status).toBe('cancelled');
    expect(await Job.countDocuments({ dedupeKey: new RegExp(`^appointment:${id}:reminder`), status: 'queued' })).toBe(0);
    expect((await p.post(`/api/appointments/${id}/cancel`)).status).toBe(409);

    // The slot can be booked again.
    const again = await p.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slots[0].startAt, mode: 'in_person' });
    expect(again.status).toBe(201);
  });

  it('prevents double booking, including simultaneous requests', async () => {
    const { profile } = await doctorWithSlots();
    const sessions = await Promise.all([1, 2, 3].map(async () => login((await createUser({ roles: ['patient'] })).email)));
    const [slot] = await firstSlot(sessions[0], profile._id);
    const body = { practitionerProfileId: String(profile._id), startAt: slot.startAt, mode: 'in_person' };
    const results = await Promise.all(sessions.map((s) => s.post('/api/appointments').send(body)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 201)) {
      expect(r.status).toBe(409);
      expect(['SLOT_TAKEN', 'SLOT_UNAVAILABLE']).toContain(r.body.error.code);
    }
    expect(await Appointment.countDocuments({ slotHeld: true })).toBe(1);
  });

  it('rejects times that are not offered, wrong modes, unverified doctors and unverified emails', async () => {
    const { profile } = await doctorWithSlots();
    const p = await login((await createUser({ roles: ['patient'] })).email);
    const [slot] = await firstSlot(p, profile._id);
    const offset = new Date(new Date(slot.startAt).getTime() + 7 * 60_000).toISOString();
    expect((await p.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: offset, mode: 'in_person' })).body.error.code).toBe('SLOT_UNAVAILABLE');
    expect((await p.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slot.startAt, mode: 'online' })).body.error.code).toBe('SLOT_UNAVAILABLE');

    const { profile: draft } = await createDoctor({ verified: false });
    expect((await p.get(`/api/doctors/${draft._id}/slots`)).status).toBe(404);

    const unverified = await login((await createUser({ roles: ['patient'], emailVerified: false })).email);
    expect((await unverified.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slot.startAt, mode: 'in_person' })).body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const doctorOnly = await login((await createDoctor()).user.email);
    expect((await doctorOnly.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slot.startAt, mode: 'in_person' })).status).toBe(403);
  });

  it('keeps appointments private to the patient and doctor', async () => {
    const { profile } = await doctorWithSlots();
    const p = await login((await createUser({ roles: ['patient'] })).email);
    const [slot] = await firstSlot(p, profile._id);
    const { body } = await p.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slot.startAt, mode: 'in_person' });
    const stranger = await login((await createUser({ roles: ['patient'] })).email);
    const otherDoctor = await login((await createDoctor()).user.email);
    expect((await stranger.get(`/api/appointments/${body.data.id}`)).status).toBe(404);
    expect((await otherDoctor.get(`/api/appointments/${body.data.id}`)).status).toBe(404);
    expect((await otherDoctor.post(`/api/appointments/${body.data.id}/confirm`)).status).toBe(404);
    expect((await p.get(`/api/appointments/${body.data.id}`)).body.data.viewerRole).toBe('patient');
  });

  it('shows hospital staff the schedule at their hospital without health details', async () => {
    const { user: doctorUser, profile } = await createDoctor();
    const { org, owner } = await createOrganization();
    await DoctorAffiliation.create({ organization: org._id, practitioner: doctorUser._id, practitionerProfile: profile._id, status: 'active', initiatedBy: 'organization', startedAt: new Date() });
    const d = await login(doctorUser.email);
    expect((await d.put('/api/doctors/me/availability').send({ availability: everyDay({ organization: String(org._id) }) })).status).toBe(200);

    const p = await login((await createUser({ roles: ['patient'] })).email);
    const [slot] = await firstSlot(p, profile._id);
    expect(slot.organization).toMatchObject({ id: String(org._id), name: org.name });
    await p.post('/api/appointments').send({ practitionerProfileId: String(profile._id), startAt: slot.startAt, mode: 'in_person', reason: 'Private symptoms' });

    const staffUser = await createUser();
    await addMember(org, staffUser, 'staff');
    const staff = await login(staffUser.email);
    const res = await staff.get(`/api/organizations/${org._id}/appointments`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).not.toHaveProperty('reason');

    const { org: otherOrg } = await createOrganization();
    expect((await staff.get(`/api/organizations/${otherOrg._id}/appointments`)).status).toBe(403);
    const ownerSession = await login(owner.email);
    expect((await ownerSession.get(`/api/organizations/${org._id}/appointments`)).body.data).toHaveLength(1);

    // Ending the affiliation removes the hospital sessions from the bookable slots.
    await DoctorAffiliation.updateOne({ organization: org._id }, { status: 'ended' });
    expect((await p.get(`/api/doctors/${profile._id}/slots`)).body.data).toHaveLength(0);
  });

  it('cancels requests the doctor never confirmed once their time passes', async () => {
    const { user, profile } = await createDoctor();
    const patient = await createUser({ roles: ['patient'] });
    const past = new Date(Date.now() - 60_000);
    const a = await Appointment.create({ referenceCode: 'APT-TEST1', patient: patient._id, practitioner: user._id, practitionerProfile: profile._id, startAt: past, endAt: new Date(past.getTime() + 1800_000), timezone: 'Asia/Kathmandu', mode: 'in_person' });
    await expireUnconfirmed();
    const updated = await Appointment.findById(a._id).lean();
    expect(updated).toMatchObject({ status: 'cancelled', slotHeld: false, cancellation: { role: 'system' } });
    await runJobs();
    expect(await Notification.countDocuments({ recipient: patient._id, type: 'appointment.expired' })).toBe(1);
  });
});
