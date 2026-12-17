/**
 * Test helpers: build the app, create users quickly, sign in, read emails from the in-memory
 * outbox, and run queued background jobs synchronously.
 */
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { processDueJobs } from '../src/modules/jobs/queue.js';
import '../src/modules/jobs/registerJobs.js';
import { memoryOutbox } from '../src/modules/notifications/providers/email.provider.js';
import { User } from '../src/modules/users/user.model.js';
import { PatientProfile } from '../src/modules/patients/patientProfile.model.js';
import { PractitionerProfile } from '../src/modules/practitioners/practitionerProfile.model.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';

export const PASSWORD = 'Str0ngPassw0rd';

let app;
export async function getApp() {
  if (!app) {
    app = createApp();
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  }
  return app;
}

export async function resetDatabase() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
  memoryOutbox.length = 0;
}

export async function runJobs() {
  return processDueJobs();
}

let counter = 0;
export function uniqueEmail(prefix = 'user') {
  counter += 1;
  return `${prefix}.${Date.now()}.${counter}@example.test`;
}

/** Last email sent to an address (after running queued jobs). */
export async function lastEmailTo(email) {
  await runJobs();
  return [...memoryOutbox].reverse().find((m) => m.to === email);
}

export function tokenFromEmail(message) {
  const match = message?.text?.match(/token=([\w-]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** Creates a user directly in the database (fast) — use for setting up scenarios. */
export async function createUser({ name = 'Test User', email = uniqueEmail(), roles = [], emailVerified = true, phone = '+9779800000000' } = {}) {
  const user = await User.create({ name, email, phone, roles, emailVerified, passwordHash: await hashPassword(PASSWORD) });
  if (roles.includes('patient')) await PatientProfile.create({ user: user._id });
  return user;
}

export async function createDoctor({ verified = true, specialization = 'General Practice', ...rest } = {}) {
  const user = await createUser({ name: rest.name ?? 'Dr. Test', roles: ['doctor'], ...rest });
  const profile = await PractitionerProfile.create({
    user: user._id,
    displayName: user.name,
    licenseNumber: `NMC-${Math.floor(Math.random() * 1e8)}`,
    specialization,
    verificationStatus: verified ? 'verified' : 'draft',
    consultationFeeMinor: 50000,
  });
  return { user, profile };
}

/** Signs in through the real API; returns an object with helpers bound to the access token. */
export async function login(email, password = PASSWORD) {
  const a = await getApp();
  const res = await request(a).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body.data.accessToken;
  const cookie = res.headers['set-cookie'];
  const as = (method, url) => request(a)[method](url).set('Authorization', `Bearer ${token}`);
  return {
    token,
    cookie,
    body: res.body.data,
    get: (url) => as('get', url),
    post: (url) => as('post', url),
    put: (url) => as('put', url),
    patch: (url) => as('patch', url),
    delete: (url) => as('delete', url),
  };
}

export const anon = async () => request(await getApp());

// ----- Organisation and admin factories -----
import { Organization } from '../src/modules/organizations/organization.model.js';
import { Membership } from '../src/modules/organizations/membership.model.js';
import { HospitalDetails } from '../src/modules/organizations/hospitalDetails.model.js';
import { PharmacyDetails } from '../src/modules/organizations/pharmacyDetails.model.js';
import { defaultPermissionsFor } from '../src/common/permissions.js';

export async function createAdmin() {
  return createUser({ name: 'Admin', roles: ['super_admin'] });
}

/** Creates an organisation owned by `owner` (a user). Defaults to verified, Kathmandu. */
export async function createOrganization({ owner, type = 'hospital', name, verified = true, location = [85.324, 27.7172], district = 'Kathmandu', province = 'Bagmati' } = {}) {
  const ownerUser = owner ?? (await createUser({ name: `${type} owner` }));
  const org = await Organization.create({
    type,
    name: name ?? `Test ${type} ${Math.floor(Math.random() * 1e6)}`,
    registrationNumber: `REG-${Math.floor(Math.random() * 1e6)}`,
    contact: { phone: '+97714000000', email: `${type}@example.test` },
    address: { municipality: 'Kathmandu Metropolitan City', district, province, country: 'NP' },
    location: { type: 'Point', coordinates: location },
    verificationStatus: verified ? 'verified' : 'draft',
  });
  if (type === 'hospital') await HospitalDetails.create({ organization: org._id, emergency: { available: true, is24x7: true } });
  else await PharmacyDetails.create({ organization: org._id, licenseNumber: 'DDA-1' });
  await Membership.create({ user: ownerUser._id, organization: org._id, organizationType: type, role: 'org_admin', permissions: defaultPermissionsFor(type, 'org_admin'), status: 'active', isOwner: true });
  return { org, owner: ownerUser };
}

export async function addMember(org, user, role) {
  return Membership.create({ user: user._id, organization: org._id, organizationType: org.type, role, permissions: defaultPermissionsFor(org.type, role), status: 'active' });
}

export const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
