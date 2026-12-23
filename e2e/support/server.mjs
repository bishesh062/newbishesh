/**
 * Backend for the end-to-end tests (started by Playwright; never used outside tests):
 *  - an in-memory MongoDB (nothing touches a real database),
 *  - the real API with its background worker on E2E_API_PORT (default 4310),
 *  - a fixture server on 127.0.0.1:E2E_FIXTURE_PORT (default 4311) that the tests use to reset the
 *    database, read the in-memory email outbox and create synthetic accounts quickly.
 * All data is synthetic. Emails are kept in memory, maps are switched off.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

const API_PORT = Number(process.env.E2E_API_PORT ?? 4310);
const FIXTURE_PORT = Number(process.env.E2E_FIXTURE_PORT ?? 4311);
const WEB_ORIGIN = process.env.E2E_WEB_ORIGIN ?? 'http://localhost:5310';

const mongo = await MongoMemoryServer.create();
Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: String(API_PORT),
  MONGODB_URI: mongo.getUri('healthcare_e2e'),
  EMAIL_PROVIDER: 'memory',
  BCRYPT_ROUNDS: '4',
  RATE_LIMIT_ENABLED: 'false',
  LOG_LEVEL: process.env.E2E_LOG_LEVEL ?? 'warn',
  MAPS_PROVIDER: 'none',
  RUN_JOBS_IN_PROCESS: 'true',
  JOB_POLL_INTERVAL_MS: '300',
  STORAGE_LOCAL_DIR: path.join(os.tmpdir(), `healthcare-e2e-storage-${process.pid}`),
  // Test-only key; real deployments generate their own (openssl rand -base64 32).
  MFA_ENCRYPTION_KEY: Buffer.from('synthetic-e2e-key-not-for-prod!!').toString('base64'),
  CLIENT_URL: WEB_ORIGIN,
  CORS_ORIGINS: WEB_ORIGIN,
});

// Imported only after the environment is set: the server reads it once at start-up.
const { connectDatabase } = await import('../../server/src/config/db.js');
const { createApp } = await import('../../server/src/app.js');
const { startJobWorker, stopJobWorker } = await import('../../server/src/modules/jobs/queue.js');
await import('../../server/src/modules/jobs/registerJobs.js');
const helpers = await import('../../server/tests/helpers.js');
const { memoryOutbox } = await import('../../server/src/modules/notifications/providers/email.provider.js');
const { Medicine } = await import('../../server/src/modules/medicines/medicine.model.js');
const { Appointment } = await import('../../server/src/modules/appointments/appointment.model.js');
const { HospitalDetails } = await import('../../server/src/modules/organizations/hospitalDetails.model.js');
const { User } = await import('../../server/src/modules/users/user.model.js');

await connectDatabase();
await Promise.all(Object.values((await import('mongoose')).default.models).map((m) => m.init()));
const api = createApp().listen(API_PORT, '127.0.0.1');
startJobWorker({ intervalMs: 300 });

/** Fixture routes: POST/GET with JSON bodies. */
const routes = {
  'GET /health': async () => ({ ok: true }),
  'POST /reset': async () => {
    await helpers.resetDatabase();
    return { ok: true };
  },
  'POST /run-jobs': async () => ({ processed: await helpers.runJobs() }),
  /** The latest email to an address, with the links it contains. */
  'GET /outbox': async (_body, query) => {
    await helpers.runJobs();
    const message = [...memoryOutbox].reverse().find((m) => m.to === query.get('to'));
    if (!message) return null;
    return { subject: message.subject, text: message.text, links: message.text.match(/https?:\/\/\S+/g) ?? [] };
  },
  'POST /users': async ({ roles = ['patient'], name = 'Synthetic User', email } = {}) => {
    const user = await helpers.createUser({ roles, name, ...(email ? { email } : {}) });
    return { id: String(user._id), email: user.email, password: helpers.PASSWORD };
  },
  'POST /admin': async () => {
    const user = await helpers.createAdmin();
    return { id: String(user._id), email: user.email, password: helpers.PASSWORD };
  },
  'POST /doctor': async ({ verified = true, name = 'Synthetic Doctor', specialization = 'General Practice' } = {}) => {
    const { user, profile } = await helpers.createDoctor({ verified, name, specialization });
    return { id: String(user._id), profileId: String(profile._id), email: user.email, password: helpers.PASSWORD };
  },
  'POST /organization': async ({ type = 'hospital', name, verified = true, location, emergencyPhone } = {}) => {
    const { org, owner } = await helpers.createOrganization({ type, name, verified, ...(location ? { location } : {}) });
    if (emergencyPhone) await HospitalDetails.updateOne({ organization: org._id }, { 'emergency.phone': emergencyPhone });
    return { id: String(org._id), ownerEmail: owner.email, password: helpers.PASSWORD };
  },
  'POST /medicine': async ({ genericName, strength = '500 mg', form = 'tablet', requiresPrescription = false } = {}) => {
    const m = await Medicine.create({ genericName, strength, form, requiresPrescription, status: 'published', sources: [{ name: 'Synthetic test source', url: 'https://example.org/source' }] });
    return { id: String(m._id) };
  },
  /** Stocks a medicine in a pharmacy through the real API, signed in as the pharmacy's owner. */
  'POST /inventory': async ({ orgId, ownerEmail, medicineId, unit = 'tablet', price = 10, quantity = 50 }) => {
    const staff = await helpers.login(ownerEmail);
    const res = await staff.post(`/api/organizations/${orgId}/inventory`).send({ medicineId, unit, price, quantity, lowStockThreshold: 5 });
    if (res.status !== 201) throw new Error(`Stocking failed: ${res.status} ${JSON.stringify(res.body)}`);
    return { id: res.body.data.id };
  },
  /** A verified synthetic doctor issues a prescription to a patient through the real API, after a visit that is under way. */
  'POST /prescription': async ({ patientEmail, items, doctorName = 'Dr. Synthetic Prescriber' }) => {
    const patient = await User.findOne({ email: patientEmail.toLowerCase() });
    const doctor = await helpers.createDoctor({ name: doctorName });
    const start = new Date(Date.now() - 10 * 60_000);
    const appt = await Appointment.create({
      referenceCode: `APT-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      patient: patient._id,
      practitioner: doctor.user._id,
      practitionerProfile: doctor.profile._id,
      startAt: start,
      endAt: new Date(start.getTime() + 30 * 60_000),
      timezone: 'Asia/Kathmandu',
      mode: 'in_person',
      status: 'confirmed',
    });
    const api = await helpers.login(doctor.user.email);
    const res = await api.post(`/api/appointments/${appt._id}/prescriptions`).send({ items, attest: true });
    if (res.status !== 201) throw new Error(`Prescribing failed: ${res.status} ${JSON.stringify(res.body)}`);
    return { id: res.body.data.id, referenceCode: res.body.data.referenceCode };
  },
  /** Moves the most recently booked appointment so it starts now (prescriptions open 30 minutes before). */
  'POST /appointments/start-latest': async () => {
    const latest = await Appointment.findOne().sort({ createdAt: -1 });
    if (!latest) return { ok: false };
    const start = new Date(Date.now() - 5 * 60_000);
    latest.set({ startAt: start, endAt: new Date(start.getTime() + 30 * 60_000) });
    await latest.save({ validateBeforeSave: false });
    return { ok: true, referenceCode: latest.referenceCode };
  },
  /** Moves an appointment so it starts now (prescriptions open 30 minutes before the start). */
  'POST /appointments/start-now': async ({ referenceCode }) => {
    const start = new Date(Date.now() - 5 * 60_000);
    const a = await Appointment.findOneAndUpdate({ referenceCode }, { startAt: start, endAt: new Date(start.getTime() + 30 * 60_000) }, { returnDocument: 'after' });
    return { ok: Boolean(a) };
  },
};

const fixtures = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) {
    res.writeHead(404).end();
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    const result = await handler(raw ? JSON.parse(raw) : {}, url.searchParams);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: err.message }));
  }
});
fixtures.listen(FIXTURE_PORT, '127.0.0.1', () => {
  console.log(`E2E backend ready: API http://127.0.0.1:${API_PORT}/api, fixtures http://127.0.0.1:${FIXTURE_PORT}`);
});

const shutdown = async () => {
  stopJobWorker();
  fixtures.close();
  api.close();
  await mongo.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
