import { beforeEach, describe, expect, it } from 'vitest';
import { addMember, anon, createAdmin, createDoctor, createOrganization, createUser, getApp, login, resetDatabase, runJobs } from '../helpers.js';
import { User } from '../../src/modules/users/user.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { Job } from '../../src/modules/jobs/job.model.js';
import { WorkerHeartbeat } from '../../src/modules/jobs/workerHeartbeat.model.js';
import { memoryOutbox } from '../../src/modules/notifications/providers/email.provider.js';
import { scrubError } from '../../src/modules/admin/system.service.js';

const HOUR = 3_600_000;
const notice = (over = {}) => ({ title: 'Synthetic maintenance notice', body: 'Test announcement text.', audience: 'patients', severity: 'maintenance', ...over });

describe('Announcements', () => {
  let admin;
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
    admin = await login((await createAdmin()).email);
  });

  it('shows a published announcement only to its audience and notifies those who allow it', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const quiet = await createUser({ roles: ['patient'] });
    await User.updateOne({ _id: quiet._id }, { $set: { 'notificationPreferences.announcements': false } });
    const doctor = await createDoctor();

    expect((await admin.post('/api/admin/announcements').send(notice({ startsAt: new Date(Date.now() + 2 * HOUR).toISOString(), endsAt: new Date(Date.now() + HOUR).toISOString() }))).body.error.details[0].path).toBe('endsAt');
    const created = await admin.post('/api/admin/announcements').send(notice());
    expect(created.body.data).toMatchObject({ status: 'draft', audience: 'patients', severityLabel: 'Planned maintenance', fanout: { status: 'not_requested' } });
    const id = created.body.data.id;

    const p = await login(patient.email);
    expect((await p.get('/api/announcements')).body.data).toEqual([]);
    const published = await admin.post(`/api/admin/announcements/${id}/publish`).send({ notifyUsers: true });
    expect(published.body.data).toMatchObject({ status: 'published', fanout: { status: 'queued' } });

    expect((await p.get('/api/announcements')).body.data).toEqual([expect.objectContaining({ id, title: 'Synthetic maintenance notice', severity: 'maintenance' })]);
    expect((await p.get('/api/announcements')).body.data[0]).not.toHaveProperty('audience');
    expect((await (await anon()).get('/api/announcements')).body.data).toEqual([]);
    expect((await (await login(doctor.user.email)).get('/api/announcements')).body.data).toEqual([]);

    await runJobs();
    const sent = await Notification.find({ type: 'announcement.published' }).lean();
    expect(sent.map((n) => String(n.recipient))).toEqual([String(patient._id)]);
    expect(memoryOutbox.filter((m) => m.subject === 'Synthetic maintenance notice').map((m) => m.to)).toEqual([patient.email]);
    expect((await admin.get('/api/admin/announcements')).body.data[0].fanout).toMatchObject({ status: 'done', recipients: 1 });

    expect((await admin.delete(`/api/admin/announcements/${id}`)).status).toBe(409);
    expect((await admin.post(`/api/admin/announcements/${id}/archive`)).body.data.status).toBe('archived');
    expect((await p.get('/api/announcements')).body.data).toEqual([]);
    expect((await p.get('/api/admin/announcements')).body.error.code).toBe('ROLE_REQUIRED');
  });

  it('sends the notification when the announcement starts, following a changed start time', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const startsAt = new Date(Date.now() + HOUR);
    const id = (await admin.post('/api/admin/announcements').send(notice({ startsAt: startsAt.toISOString() }))).body.data.id;
    await admin.post(`/api/admin/announcements/${id}/publish`).send({ notifyUsers: true });
    const queued = () => Job.findOne({ type: 'announcement.fanout', status: 'queued' }).lean();
    expect((await queued()).runAt.getTime()).toBe(startsAt.getTime());

    const later = new Date(Date.now() + 3 * HOUR);
    expect((await admin.put(`/api/admin/announcements/${id}`).send(notice({ startsAt: later.toISOString() }))).status).toBe(200);
    expect((await queued()).runAt.getTime()).toBe(later.getTime());

    // A job that runs before the start (an edit racing the worker) waits instead of sending early.
    await Job.updateOne({ type: 'announcement.fanout', status: 'queued' }, { $set: { runAt: new Date(Date.now() - 1000) } });
    await runJobs();
    expect(await Notification.countDocuments({ type: 'announcement.published' })).toBe(0);
    expect((await queued()).runAt.getTime()).toBe(later.getTime());

    // Moving the start into the past sends it straight away.
    await admin.put(`/api/admin/announcements/${id}`).send(notice({ startsAt: new Date(Date.now() - 60_000).toISOString() }));
    await runJobs();
    expect((await Notification.find({ type: 'announcement.published' }).lean()).map((n) => String(n.recipient))).toEqual([String(patient._id)]);
  });

  it('respects the time window and reaches visitors and organisation staff when chosen', async () => {
    const { org } = await createOrganization({ type: 'pharmacy' });
    const staff = await createUser({ name: 'Synthetic pharmacist' });
    await addMember(org, staff, 'pharmacist');

    const everyone = (await admin.post('/api/admin/announcements').send(notice({ audience: 'everyone', severity: 'info' }))).body.data.id;
    const later = (await admin.post('/api/admin/announcements').send(notice({ audience: 'everyone', title: 'Later', startsAt: new Date(Date.now() + HOUR).toISOString() }))).body.data.id;
    const staffOnly = (await admin.post('/api/admin/announcements').send(notice({ audience: 'organization_staff', title: 'Staff only' }))).body.data.id;
    for (const id of [everyone, later, staffOnly]) await admin.post(`/api/admin/announcements/${id}/publish`).send({});

    expect((await (await anon()).get('/api/announcements')).body.data.map((a) => a.id)).toEqual([everyone]);
    const s = await login(staff.email);
    expect((await s.get('/api/announcements')).body.data.map((a) => a.title).sort()).toEqual(['Staff only', 'Synthetic maintenance notice']);

    const past = (await admin.post('/api/admin/announcements').send(notice({ endsAt: new Date(Date.now() - HOUR).toISOString(), startsAt: new Date(Date.now() - 2 * HOUR).toISOString() }))).body.data.id;
    expect((await admin.post(`/api/admin/announcements/${past}/publish`).send({})).body.error.details[0].path).toBe('endsAt');
  });
});

describe('System status', () => {
  let adminUser;
  let admin;
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
    adminUser = await createAdmin();
    admin = await login(adminUser.email);
  });

  it('reports configuration and problems to Super Admins only, without personal data', async () => {
    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.get('/api/admin/system')).body.error.code).toBe('ROLE_REQUIRED');

    await Job.create({
      type: 'email.send',
      payload: { to: 'someone@example.test', text: 'secret link https://x.test/reset?token=abc' },
      status: 'failed',
      attempts: 5,
      lastError: 'SMTP 550 mailbox someone@example.test rejected; token=abcdef0123456789abcdef0123456789abcd',
    });
    const res = await admin.get('/api/admin/system');
    expect(res.status).toBe(200);
    const s = res.body.data;
    expect(s.overall).toBe('down'); // no worker is running inside the tests
    expect(s.attention.map((a) => a.area)).toEqual(expect.arrayContaining(['Background jobs', 'Email', 'Emergency', 'Symptom assessment']));
    expect(s.database).toMatchObject({ connected: true });
    expect(s.notifications.email).toMatchObject({ provider: 'memory', live: false });
    expect(s.jobs.recentFailures).toHaveLength(1);
    const body = JSON.stringify(s);
    expect(body).not.toContain('someone@example.test');
    expect(body).not.toContain('abcdef0123456789');
    expect(body).not.toContain('secret link');
    expect(s.jobs.recentFailures[0].error).toBe('SMTP 550 mailbox [email] rejected; token=[redacted]');

    await WorkerHeartbeat.create({ workerId: 'test-worker', hostname: 'test', pid: 1, startedAt: new Date(), lastTickAt: new Date() });
    const withWorker = (await admin.get('/api/admin/system')).body.data;
    expect(withWorker.jobs.workers).toHaveLength(1);
    expect(withWorker.attention.find((a) => a.level === 'critical')).toBeUndefined();

    const failedId = s.jobs.recentFailures[0].id;
    expect((await admin.post(`/api/admin/system/jobs/${failedId}/retry`)).body.data).toMatchObject({ status: 'queued', attempts: 0 });
    expect((await admin.post(`/api/admin/system/jobs/${failedId}/retry`)).status).toBe(409);
  });

  it('sends a test email to the administrator and reports the job', async () => {
    const sent = await admin.post('/api/admin/system/test-email');
    expect(sent.status).toBe(202);
    expect(sent.body.data).toMatchObject({ provider: 'memory', live: false });
    await runJobs();
    expect(memoryOutbox.find((m) => m.to === adminUser.email)?.subject).toMatch(/^Test email from /);
    expect((await admin.get(`/api/admin/system/jobs/${sent.body.data.jobId}`)).body.data.status).toBe('completed');
  });

  it('scrubs addresses and tokens from error text', () => {
    expect(scrubError('to a.b+c@mail.example.com failed: key=SECRET123')).toBe('to [email] failed: key=[redacted]');
    expect(scrubError(null)).toBeNull();
  });
});
