import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getApp, resetDatabase, createUser, createDoctor, createOrganization, login, runJobs } from '../helpers.js';
import { memoryOutbox } from '../../src/modules/notifications/providers/email.provider.js';
import { notify } from '../../src/modules/notifications/notifications.service.js';
import { User } from '../../src/modules/users/user.model.js';

describe('Hospital affiliations', () => {
  let app;
  beforeEach(async () => {
    app = await getApp();
    await resetDatabase();
  });

  it('hospital invites a verified doctor, doctor accepts, and the link appears publicly', async () => {
    const { org, owner } = await createOrganization({ type: 'hospital', name: 'Demo City Hospital' });
    const { user, profile } = await createDoctor({ verified: true });
    const hospital = await login(owner.email);
    const doctor = await login(user.email);

    const invite = await hospital.post(`/api/organizations/${org._id}/affiliations`).send({ practitionerProfileId: String(profile._id), department: 'Pediatrics' });
    expect(invite.status).toBe(201);
    expect((await hospital.post(`/api/organizations/${org._id}/affiliations`).send({ practitionerProfileId: String(profile._id) })).status).toBe(409);

    const mine = await doctor.get('/api/doctors/me/affiliations');
    expect(mine.body.data[0]).toMatchObject({ status: 'invited', organization: { name: 'Demo City Hospital' } });
    expect((await doctor.post(`/api/doctors/me/affiliations/${invite.body.data.id}/accept`)).status).toBe(200);

    const pub = await request(app).get(`/api/doctors/${profile._id}`);
    expect(pub.body.data.affiliations[0].organization.name).toBe('Demo City Hospital');
    expect((await request(app).get(`/api/doctors?hospitalId=${org._id}`)).body.data).toHaveLength(1);

    // Doctor schedules a session at the hospital; ending the affiliation removes it.
    await doctor.put('/api/doctors/me/availability').send({ availability: [{ dayOfWeek: 3, startTime: '10:00', endTime: '12:00', organization: String(org._id) }] });
    expect((await hospital.post(`/api/organizations/${org._id}/affiliations/${invite.body.data.id}/end`)).status).toBe(200);
    expect((await doctor.get('/api/doctors/me')).body.data.availability).toHaveLength(0);
  });

  it('doctor requests affiliation; only that hospital can accept; unverified parties are blocked', async () => {
    const { org, owner } = await createOrganization({ type: 'hospital' });
    const { org: otherOrg, owner: otherOwner } = await createOrganization({ type: 'hospital' });
    const { user } = await createDoctor({ verified: true });
    const doctor = await login(user.email);

    const req1 = await doctor.post('/api/doctors/me/affiliations').send({ organizationId: String(org._id) });
    expect(req1.status).toBe(201);
    const other = await login(otherOwner.email);
    expect((await other.post(`/api/organizations/${otherOrg._id}/affiliations/${req1.body.data.id}/accept`)).status).toBe(404);
    expect((await other.post(`/api/organizations/${org._id}/affiliations/${req1.body.data.id}/accept`)).status).toBe(403);

    const hospital = await login(owner.email);
    expect((await hospital.post(`/api/organizations/${org._id}/affiliations/${req1.body.data.id}/accept`)).status).toBe(200);

    const { user: unverifiedDoctor } = await createDoctor({ verified: false });
    const unverified = await login(unverifiedDoctor.email);
    expect((await unverified.post('/api/doctors/me/affiliations').send({ organizationId: String(org._id) })).status).toBe(403);

    const { org: draftHospital, owner: draftOwner } = await createOrganization({ type: 'hospital', verified: false });
    const { profile: p2 } = await createDoctor({ verified: true });
    const draft = await login(draftOwner.email);
    expect((await draft.post(`/api/organizations/${draftHospital._id}/affiliations`).send({ practitionerProfileId: String(p2._id) })).status).toBe(403);
  });

  it('pharmacies cannot use hospital affiliation endpoints', async () => {
    const { org, owner } = await createOrganization({ type: 'pharmacy' });
    const { profile } = await createDoctor({ verified: true });
    const pharmacy = await login(owner.email);
    const res = await pharmacy.post(`/api/organizations/${org._id}/affiliations`).send({ practitionerProfileId: String(profile._id) });
    expect(res.status).toBe(403);
  });
});

describe('Notifications', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('stores in-app notifications, counts unread and only lets the owner mark them read', async () => {
    const a = await createUser();
    const b = await createUser();
    const n = await notify(a._id, { category: 'account', type: 'test.event', title: 'Hello', body: 'World' });
    const sessionA = await login(a.email);
    const sessionB = await login(b.email);
    expect((await sessionA.get('/api/notifications/unread-count')).body.data.count).toBe(1);
    expect((await sessionB.post(`/api/notifications/${n._id}/read`)).status).toBe(404);
    expect((await sessionA.post(`/api/notifications/${n._id}/read`)).status).toBe(204);
    expect((await sessionA.get('/api/notifications/unread-count')).body.data.count).toBe(0);
  });

  it('keeps medical details out of emails unless the user opts in, and respects preferences', async () => {
    const user = await createUser();
    await notify(user._id, { category: 'prescription', type: 'prescription.issued', title: 'New prescription: Amoxicillin', body: 'From Dr. X', sensitive: true });
    await runJobs();
    const generic = memoryOutbox.find((m) => m.to === user.email);
    expect(generic.subject).not.toMatch(/Amoxicillin/);
    expect(generic.text).not.toMatch(/Amoxicillin/);

    await User.updateOne({ _id: user._id }, { $set: { 'notificationPreferences.showDetailsInNotifications': true } });
    await notify(user._id, { category: 'prescription', type: 'prescription.issued', title: 'New prescription: Amoxicillin', sensitive: true });
    await runJobs();
    expect(memoryOutbox.some((m) => m.to === user.email && /Amoxicillin/.test(m.subject))).toBe(true);

    memoryOutbox.length = 0;
    await User.updateOne({ _id: user._id }, { $set: { 'notificationPreferences.orderUpdates': false } });
    await notify(user._id, { category: 'order', type: 'order.updated', title: 'Order ready' });
    await runJobs();
    expect(memoryOutbox).toHaveLength(0);
  });

  it('refuses push subscriptions when push is not configured', async () => {
    const user = await createUser();
    const s = await login(user.email);
    const res = await s.post('/api/notifications/push-subscriptions').send({ endpoint: 'https://push.example/abc', keys: { p256dh: 'x'.repeat(20), auth: 'y'.repeat(10) } });
    expect(res.status).toBe(503);
  });
});

describe('Patient profile', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('updates details and history lists with validation', async () => {
    const user = await createUser({ roles: ['patient'] });
    const s = await login(user.email);
    const update = await s.patch('/api/patients/me/profile').send({ dateOfBirth: '1990-05-14', bloodGroup: 'O+', address: { district: 'Kaski', province: 'Gandaki' } });
    expect(update.status).toBe(200);
    expect(update.body.data.age).toBeGreaterThan(30);

    expect((await s.patch('/api/patients/me/profile').send({ dateOfBirth: '2999-01-01' })).status).toBe(400);
    expect((await s.patch('/api/patients/me/profile').send({ address: { district: 'Kaski', province: 'Bagmati' } })).status).toBe(400);

    // Sending a field empty clears it; fields not sent are kept.
    const cleared = await s.patch('/api/patients/me/profile').send({ address: { municipality: 'Pokhara', district: '' } });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.address).toMatchObject({ municipality: 'Pokhara', province: 'Gandaki' });
    expect(cleared.body.data.address.district).toBeUndefined();
    expect(cleared.body.data.bloodGroup).toBe('O+');

    const allergies = await s.put('/api/patients/me/allergies').send([{ substance: 'Penicillin', reaction: 'Rash', severity: 'moderate' }]);
    expect(allergies.body.data.allergies[0].substance).toBe('Penicillin');
    const contacts = await s.put('/api/patients/me/emergency-contacts').send([{ name: 'Hari', relationship: 'Brother', phone: '9801111111' }]);
    expect(contacts.body.data.emergencyContacts[0].phone).toBe('+9779801111111');
    expect((await s.put('/api/patients/me/emergency-contacts').send(Array(6).fill({ name: 'X', phone: '9801111111' }))).status).toBe(400);
  });

  it('keeps the patient API for patients, and lets other users add a patient profile', async () => {
    const { user } = await createDoctor();
    const s = await login(user.email);
    expect((await s.get('/api/patients/me/profile')).status).toBe(403);
    expect((await s.post('/api/patients/profile')).status).toBe(201);
    const again = await login(user.email);
    expect((await again.get('/api/patients/me/profile')).status).toBe(200);
    expect(again.body.portals.map((p) => p.key)).toEqual(['patient', 'doctor']);
  });
});
