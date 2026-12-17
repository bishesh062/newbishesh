import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getApp, resetDatabase, createUser, createDoctor, createAdmin, createOrganization, login, PDF_BYTES, runJobs } from '../helpers.js';
import { memoryOutbox } from '../../src/modules/notifications/providers/email.provider.js';
import { User } from '../../src/modules/users/user.model.js';

describe('Doctor verification and administration', () => {
  let app;
  beforeEach(async () => {
    app = await getApp();
    await resetDatabase();
  });

  it('runs the full doctor verification workflow and only lists verified doctors publicly', async () => {
    const { user, profile } = await createDoctor({ verified: false, name: 'Dr. Anjali Karki', specialization: 'Pediatrics' });
    const admin = await createAdmin();
    const doctor = await login(user.email);
    const adminSession = await login(admin.email);

    // Not visible publicly while in draft.
    expect((await request(app).get('/api/doctors')).body.data).toHaveLength(0);
    expect((await request(app).get(`/api/doctors/${profile._id}`)).status).toBe(404);

    // Submission requires qualifications and documents.
    const early = await doctor.post('/api/doctors/me/submit-verification');
    expect(early.status).toBe(400);

    const updated = await doctor.patch('/api/doctors/me').send({
      qualifications: [{ degree: 'MBBS', institution: 'Tribhuvan University', year: 2015 }],
      experienceYears: 8,
      consultationFee: 800,
      bio: 'Child health specialist.',
      practiceAddress: { municipality: 'Lalitpur Metropolitan City', district: 'Lalitpur', province: 'Bagmati' },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.consultationFee).toBe(800);

    const upload = await doctor.post('/api/doctors/me/credentials').attach('file', PDF_BYTES, 'nmc-certificate.pdf');
    expect(upload.status).toBe(201);
    // Credentials are private: other users cannot download them, admins can.
    const stranger = await login((await createUser()).email);
    expect((await stranger.get(upload.body.data.url)).status).toBe(403);
    expect((await adminSession.get(upload.body.data.url)).status).toBe(200);

    const submitted = await doctor.post('/api/doctors/me/submit-verification');
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.verificationStatus).toBe('pending');

    const queue = await adminSession.get('/api/admin/verifications?type=practitioner');
    expect(queue.body.data.map((q) => q.id)).toContain(String(profile._id));

    const rejectWithoutNotes = await adminSession.post(`/api/admin/verifications/practitioners/${profile._id}/decision`).send({ decision: 'reject' });
    expect(rejectWithoutNotes.status).toBe(400);

    const verified = await adminSession.post(`/api/admin/verifications/practitioners/${profile._id}/decision`).send({ decision: 'verify' });
    expect(verified.status).toBe(200);
    expect(verified.body.data.verificationStatus).toBe('verified');

    // The doctor is notified in-app and by email.
    const notifications = await doctor.get('/api/notifications');
    expect(notifications.body.data[0].type).toBe('practitioner.verified');
    await runJobs();
    expect(memoryOutbox.some((m) => m.to === user.email && /verified/i.test(m.subject))).toBe(true);

    const search = await request(app).get('/api/doctors?specialization=Pediatrics');
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0]).toMatchObject({ displayName: 'Dr. Anjali Karki', verified: true, consultationFee: 800 });
    expect((await request(app).get('/api/doctors?q=anjali')).body.data).toHaveLength(1);
    expect((await request(app).get(`/api/doctors/${profile._id}`)).status).toBe(200);

    // A verified registration number is locked.
    expect((await doctor.patch('/api/doctors/me').send({ licenseNumber: 'NMC-OTHER' })).status).toBe(403);

    // Suspended doctors disappear from search.
    await adminSession.post(`/api/admin/verifications/practitioners/${profile._id}/decision`).send({ decision: 'suspend', notes: 'Under investigation' });
    expect((await request(app).get('/api/doctors')).body.data).toHaveLength(0);
  });

  it('hides doctors whose user account is suspended', async () => {
    const { user } = await createDoctor({ verified: true });
    expect((await request(app).get('/api/doctors')).body.data).toHaveLength(1);
    await User.updateOne({ _id: user._id }, { $set: { status: 'suspended' } });
    expect((await request(app).get('/api/doctors')).body.data).toHaveLength(0);
  });

  it('validates weekly availability (overlaps, affiliation-only hospitals)', async () => {
    const { user } = await createDoctor({ verified: true });
    const doctor = await login(user.email);
    const overlap = await doctor.put('/api/doctors/me/availability').send({
      availability: [
        { dayOfWeek: 1, startTime: '09:00', endTime: '12:00' },
        { dayOfWeek: 1, startTime: '11:00', endTime: '13:00' },
      ],
    });
    expect(overlap.status).toBe(400);

    const { org } = await createOrganization({ type: 'hospital' });
    const notAffiliated = await doctor.put('/api/doctors/me/availability').send({ availability: [{ dayOfWeek: 2, startTime: '09:00', endTime: '12:00', organization: String(org._id) }] });
    expect(notAffiliated.status).toBe(400);

    const ok = await doctor.put('/api/doctors/me/availability').send({ availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00', slotMinutes: 30 }] });
    expect(ok.status).toBe(200);
    expect(ok.body.data.availability).toHaveLength(1);
  });

  it('restricts every admin endpoint to super admins', async () => {
    const patient = await login((await createUser({ roles: ['patient'] })).email);
    const { owner } = await createOrganization({ type: 'pharmacy' });
    const orgAdmin = await login(owner.email);
    for (const session of [patient, orgAdmin]) {
      expect((await session.get('/api/admin/stats')).status).toBe(403);
      expect((await session.get('/api/admin/users')).status).toBe(403);
      expect((await session.get('/api/admin/verifications')).status).toBe(403);
    }
    expect((await request(app).get('/api/admin/stats')).status).toBe(401);
  });

  it('verifies organizations, suspends users and protects admin accounts', async () => {
    const admin = await createAdmin();
    const adminSession = await login(admin.email);
    const { org, owner } = await createOrganization({ type: 'pharmacy', verified: false });
    await org.updateOne({ verificationStatus: 'pending', submittedAt: new Date() });

    const review = await adminSession.get(`/api/admin/verifications/organizations/${org._id}`);
    expect(review.status).toBe(200);
    expect(review.body.data.members[0].user.email).toBe(owner.email);

    const byRegistration = await adminSession.get('/api/admin/organizations').query({ q: org.registrationNumber });
    expect(byRegistration.body.data.map((o) => o.id)).toEqual([String(org._id)]);

    const decision = await adminSession.post(`/api/admin/verifications/organizations/${org._id}/decision`).send({ decision: 'verify' });
    expect(decision.body.data.verificationStatus).toBe('verified');
    const ownerSession = await login(owner.email);
    expect((await ownerSession.get('/api/notifications')).body.data[0].type).toBe('organization.verified');

    // Suspend a user: their sessions end immediately.
    const target = await createUser({ roles: ['patient'] });
    const targetSession = await login(target.email);
    const suspended = await adminSession.patch(`/api/admin/users/${target._id}/status`).send({ status: 'suspended', reason: 'Abuse' });
    expect(suspended.status).toBe(200);
    expect((await targetSession.get('/api/me')).status).toBe(403);

    expect((await adminSession.patch(`/api/admin/users/${admin._id}/status`).send({ status: 'suspended' })).status).toBe(403);
    const otherAdmin = await createAdmin();
    expect((await adminSession.patch(`/api/admin/users/${otherAdmin._id}/status`).send({ status: 'suspended' })).status).toBe(403);

    const stats = await adminSession.get('/api/admin/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.data.totals.pharmacies).toBe(1);

    const audit = await adminSession.get('/api/admin/audit-logs?action=admin.');
    expect(audit.body.data.some((e) => e.action === 'admin.organization.verify')).toBe(true);
  });
});
