/**
 * The security tests listed in the master specification (§30 "Security Testing"), in one place.
 * Each attempt must be rejected by the backend. Module tests cover many of these paths in more
 * depth; this file checks the whole matrix against one shared set of synthetic accounts.
 *
 * Every attack is paired with a control: the rightful owner succeeds on the same request, or the
 * route is shown to exist. Without that, a mistyped path would "pass" with a route-level 404.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PDF_BYTES, addMember, anon, createAdmin, createDoctor, createOrganization, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { Medicine } from '../../src/modules/medicines/medicine.model.js';
import { InventoryItem } from '../../src/modules/inventory/inventory.model.js';
import { PharmacyOrder } from '../../src/modules/orders/pharmacyOrder.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { MedicationDose } from '../../src/modules/medications/medication.model.js';
import { PractitionerProfile } from '../../src/modules/practitioners/practitionerProfile.model.js';
import { User } from '../../src/modules/users/user.model.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const SOURCE = { name: 'Synthetic test source', url: 'https://example.org/source' };
const UNKNOWN_ID = '0123456789abcdef01234567';
const label = (res) => `${res.req.method} ${res.req.path} -> ${res.status} ${res.body?.error?.code ?? ''}`;

/** Refused (403 or 404) without data, by a route that exists: an unknown route also answers 404. */
function denied(res) {
  expect(res.body?.error?.message ?? '', `${label(res)} must reach a real route`).not.toMatch(/^No route for /);
  return [403, 404].includes(res.status) && res.body.data === undefined;
}

async function appointmentFor(patient, doctor) {
  const start = new Date(Date.now() - 10 * 60_000);
  return Appointment.create({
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
}

/** Two of everything, so every attempt has a real target in another account or organisation. */
async function buildWorld() {
  const w = {};
  w.patientA = await createUser({ roles: ['patient'], name: 'Synthetic Patient A' });
  w.patientB = await createUser({ roles: ['patient'], name: 'Synthetic Patient B' });
  w.a = await login(w.patientA.email);
  w.b = await login(w.patientB.email);

  w.doctor1 = await createDoctor({ name: 'Synthetic Doctor One' });
  w.doctor2 = await createDoctor({ name: 'Synthetic Doctor Two' });
  w.unverified = await createDoctor({ name: 'Synthetic Unverified Doctor', verified: false });
  w.d1 = await login(w.doctor1.user.email);
  w.d2 = await login(w.doctor2.user.email);
  w.du = await login(w.unverified.user.email);
  w.admin = await login((await createAdmin()).email);

  const p1 = await createOrganization({ type: 'pharmacy', name: 'Synthetic Pharmacy One' });
  const p2 = await createOrganization({ type: 'pharmacy', name: 'Synthetic Pharmacy Two' });
  const h1 = await createOrganization({ type: 'hospital', name: 'Synthetic Hospital One' });
  const h2 = await createOrganization({ type: 'hospital', name: 'Synthetic Hospital Two' });
  Object.assign(w, { pharmacy1: p1.org, pharmacy2: p2.org, hospital1: h1.org, hospital2: h2.org });
  w.p1 = await login(p1.owner.email);
  w.p2 = await login(p2.owner.email);
  w.h1 = await login(h1.owner.email);
  w.h2 = await login(h2.owner.email);
  const counter = await createUser({ name: 'Synthetic Counter Staff' });
  await addMember(p1.org, counter, 'staff');
  w.counter = await login(counter.email);

  // Patient A's data: an appointment, consultation note and prescription with doctor 1, a reminder
  // schedule with a recorded dose, a medical record file, an expense with a receipt, an order and
  // a notification.
  w.appointment = await appointmentFor(w.patientA, w.doctor1);
  expect((await w.d1.put(`/api/appointments/${w.appointment._id}/consultation`).send({ chiefComplaint: 'Synthetic complaint' })).status).toBe(200);
  const rx = await w.d1.post(`/api/appointments/${w.appointment._id}/prescriptions`).send({
    items: [{ name: 'Synthetic medicine', strength: '10 mg', form: 'tablet', dose: '1 tablet', frequency: 'Twice daily', durationDays: 5 }],
    attest: true,
  });
  expect(rx.status).toBe(201);
  w.prescription = rx.body.data;
  const schedule = await w.a.post('/api/medications').send({ prescriptionId: w.prescription.id, itemIndex: 0, times: ['08:00', '20:00'], confirmInstructions: true });
  expect(schedule.status).toBe(201);
  w.schedule = schedule.body.data;
  // Which reminder slots accept a dose depends on the time of day, so the dose is stored directly.
  const now = new Date();
  w.dose = await MedicationDose.create({ schedule: w.schedule.id, patient: w.patientA._id, at: now, status: 'taken', takenAt: now, recordedAt: now, source: 'patient' });

  const record = await w.a.post('/api/patients/me/records').field('title', 'Synthetic lab report').field('recordType', 'lab_report').attach('file', PDF_BYTES, 'synthetic.pdf');
  expect(record.status).toBe(201);
  w.record = record.body.data;
  const expense = await w.a.post('/api/expenses').send({ category: 'laboratory', amount: 500, date: '2026-12-01', description: 'Synthetic test' });
  expect(expense.status).toBe(201);
  w.expense = expense.body.data;
  const receipt = await w.a.post(`/api/expenses/${w.expense.id}/receipt`).attach('file', PNG, 'receipt.png');
  expect(receipt.status).toBe(201);
  w.receiptUrl = receipt.body.data.receipt.url;

  w.medicine = await Medicine.create({ genericName: 'Synthetic paracetamol', strength: '500 mg', form: 'tablet', requiresPrescription: false, status: 'published', sources: [SOURCE] });
  const item1 = await w.p1.post(`/api/organizations/${w.pharmacy1._id}/inventory`).send({ medicineId: String(w.medicine._id), unit: 'tablet', price: 2, quantity: 50 });
  const item2 = await w.p2.post(`/api/organizations/${w.pharmacy2._id}/inventory`).send({ medicineId: String(w.medicine._id), unit: 'tablet', price: 3, quantity: 50 });
  expect([item1.status, item2.status]).toEqual([201, 201]);
  w.item1 = item1.body.data;
  w.item2 = item2.body.data;
  const order = await w.a.post('/api/patients/me/orders').send({ pharmacyId: String(w.pharmacy1._id), items: [{ inventoryItemId: w.item1.id, quantity: 2 }], contactPhone: '+9779800000001' });
  expect(order.status).toBe(201);
  w.order = order.body.data;
  w.notification = await Notification.findOne({ recipient: w.patientA._id }).lean();
  expect(w.notification).toBeTruthy();

  // Documents: doctor 1's registration certificate and photo, pharmacy 1's licence.
  const credential = await w.d1.post('/api/doctors/me/credentials').attach('file', PDF_BYTES, 'registration.pdf');
  expect(credential.status).toBe(201);
  w.credentialUrl = `/api/files/${credential.body.data.id}`;
  const photo = await w.d1.post('/api/doctors/me/photo').attach('file', PNG, 'photo.png');
  expect(photo.status).toBe(201);
  w.photoUrl = photo.body.data.photoUrl;
  const licence = await w.p1.post(`/api/organizations/${w.pharmacy1._id}/documents`).attach('file', PDF_BYTES, 'licence.pdf');
  expect(licence.status).toBe(201);
  w.licenceUrl = `/api/files/${licence.body.data.id}`;
  return w;
}

describe('Security matrix (master specification §30)', () => {
  let w;
  beforeAll(async () => {
    await getApp();
    await resetDatabase();
    w = await buildWorld();
  });

  it("a patient cannot read or change another patient's records, prescriptions, appointments, reminders, expenses or orders", async () => {
    const { a, b } = w;
    const reads = [
      `/api/appointments/${w.appointment._id}`,
      `/api/appointments/${w.appointment._id}/consultation`,
      `/api/prescriptions/${w.prescription.id}`,
      `/api/prescriptions/${w.prescription.id}/versions`,
      `/api/prescriptions/${w.prescription.id}/pdf`,
      `/api/medications/${w.schedule.id}`,
      `/api/expenses/${w.expense.id}`,
      `/api/patients/me/orders/${w.order.id}`,
    ];
    for (const path of reads) {
      expect((await a.get(path)).status, `owner reads ${path}`).toBe(200);
      const res = await b.get(path);
      expect(denied(res), label(res)).toBe(true);
    }
    for (const res of [
      await b.put(`/api/medications/${w.schedule.id}`).send({ times: ['09:00', '21:00'], confirmInstructions: true }),
      await b.post(`/api/medications/${w.schedule.id}/doses`).send({ status: 'skipped' }),
      await b.delete(`/api/medications/doses/${w.dose._id}`),
      await b.delete(`/api/medications/${w.schedule.id}`),
      await b.patch(`/api/patients/me/records/${w.record.id}`).send({ title: 'Changed by someone else' }),
      await b.delete(`/api/patients/me/records/${w.record.id}`),
      await b.put(`/api/expenses/${w.expense.id}`).send({ category: 'laboratory', amount: 1, date: '2026-12-01' }),
      await b.delete(`/api/expenses/${w.expense.id}/receipt`),
      await b.delete(`/api/expenses/${w.expense.id}`),
      await b.post(`/api/patients/me/orders/${w.order.id}/cancel`).send({ reason: 'Synthetic attack' }),
      await b.post(`/api/appointments/${w.appointment._id}/cancel`).send({ reason: 'Synthetic attack' }),
      await b.post(`/api/notifications/${w.notification._id}/read`),
    ]) {
      expect(denied(res), label(res)).toBe(true);
    }
    // Lists contain only the caller's own items; patients cannot use the doctors' patient list.
    for (const [path, id] of [
      ['/api/patients/me/records', w.record.id],
      ['/api/medications', w.schedule.id],
      ['/api/expenses', w.expense.id],
      ['/api/patients/me/orders', w.order.id],
      ['/api/patients/me/prescriptions', w.prescription.id],
      ['/api/notifications', String(w.notification._id)],
    ]) {
      const own = await a.get(path);
      const theirs = await b.get(path);
      expect([own.status, theirs.status], path).toEqual([200, 200]);
      expect(JSON.stringify(own.body), path).toContain(id);
      expect(JSON.stringify(theirs.body), path).not.toContain(id);
    }
    expect((await b.get('/api/doctors/me/patients')).status).toBe(403);
    // Nothing changed for patient A.
    const after = await a.get(`/api/medications/${w.schedule.id}`);
    expect(after.body.data.status).toBe('active');
    expect(after.body.data.times).toEqual(['08:00', '20:00']);
    expect((await a.get('/api/patients/me/records')).body.data[0].title).toBe('Synthetic lab report');
    const expense = (await a.get(`/api/expenses/${w.expense.id}`)).body.data;
    expect(expense.amount).toBe(500);
    expect(expense.receipt).toBeTruthy();
    expect((await a.get(`/api/patients/me/orders/${w.order.id}`)).body.data.status).toBe('requested');
    expect((await a.get(`/api/appointments/${w.appointment._id}`)).body.data.status).toBe('confirmed');
    expect((await Notification.findById(w.notification._id).lean()).readAt ?? null).toBeNull();
  });

  it('a doctor cannot see patients they are not treating, and even the treating doctor needs consent for the history', async () => {
    const patientId = w.patientA._id;
    const history = ['records', 'prescriptions', 'consultations', 'assessments'];
    // Without consent, both the treating and the unrelated doctor are refused the patient's history.
    for (const api of [w.d1, w.d2]) {
      for (const path of history) {
        const res = await api.get(`/api/doctors/me/patients/${patientId}/${path}`);
        expect([res.status, res.body.error?.code], path).toEqual([403, 'CONSENT_REQUIRED']);
        expect(res.body.data).toBeUndefined();
      }
    }
    expect((await w.d1.get(`/api/doctors/me/patients/${patientId}`)).status).toBe(200);
    expect(denied(await w.d2.get(`/api/doctors/me/patients/${patientId}`))).toBe(true);
    // Consent opens exactly the shared kinds, for that doctor only, until it is withdrawn.
    const grant = await w.a.post('/api/patients/me/consents').send({ practitionerProfileId: String(w.doctor1.profile._id), scopes: ['prescriptions'], expiresInDays: 1 });
    expect(grant.status).toBe(201);
    expect((await w.d1.get(`/api/doctors/me/patients/${patientId}/prescriptions`)).status).toBe(200);
    expect((await w.d1.get(`/api/doctors/me/patients/${patientId}/records`)).status).toBe(403);
    expect((await w.d2.get(`/api/doctors/me/patients/${patientId}/prescriptions`)).status).toBe(403);
    expect((await w.a.delete(`/api/patients/me/consents/${grant.body.data.id}`)).status).toBe(204);
    expect((await w.d1.get(`/api/doctors/me/patients/${patientId}/prescriptions`)).status).toBe(403);
    // What belongs to the appointment is the treating doctor's alone.
    for (const path of [
      `/api/appointments/${w.appointment._id}`,
      `/api/appointments/${w.appointment._id}/consultation`,
      `/api/appointments/${w.appointment._id}/prescriptions`,
      `/api/prescriptions/${w.prescription.id}`,
      `/api/prescriptions/${w.prescription.id}/pdf`,
    ]) {
      expect((await w.d1.get(path)).status, `treating doctor reads ${path}`).toBe(200);
      const res = await w.d2.get(path);
      expect(denied(res), label(res)).toBe(true);
    }
    for (const res of [
      await w.d2.get(`/api/appointments/${w.appointment._id}/assessment`),
      await w.d2.put(`/api/appointments/${w.appointment._id}/consultation`).send({ chiefComplaint: 'Written by another doctor' }),
      await w.d2.post(`/api/appointments/${w.appointment._id}/complete`).send({}),
    ]) {
      expect(denied(res), label(res)).toBe(true);
    }
    const listed = await w.d2.get('/api/doctors/me/patients');
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.body)).not.toContain(String(patientId));
    expect((await w.d1.get(`/api/doctors/me/patients/${patientId}/records`)).body.error.code).toBe('CONSENT_REQUIRED');
    expect((await w.d1.get(`/api/appointments/${w.appointment._id}/consultation`)).body.data.chiefComplaint).toBe('Synthetic complaint');
  });

  it("a pharmacy cannot reach another pharmacy's inventory, orders or reports, even through its own URLs", async () => {
    const other = w.pharmacy1._id;
    const own = w.pharmacy2._id;
    const stockChange = { type: 'adjustment', change: -50, reason: 'Synthetic attack' };
    // Through the other pharmacy's address: refused before anything is looked up.
    for (const res of [
      await w.p2.get(`/api/organizations/${other}/inventory`),
      await w.p2.post(`/api/organizations/${other}/inventory`).send({ medicineId: String(w.medicine._id), unit: 'strip', quantity: 1 }),
      await w.p2.patch(`/api/organizations/${other}/inventory/${w.item1.id}`).send({ price: 1 }),
      await w.p2.post(`/api/organizations/${other}/inventory/${w.item1.id}/stock`).send(stockChange),
      await w.p2.get(`/api/organizations/${other}/inventory/${w.item1.id}/movements`),
      await w.p2.get(`/api/organizations/${other}/orders`),
      await w.p2.get(`/api/organizations/${other}/orders/${w.order.id}`),
      await w.p2.post(`/api/organizations/${other}/orders/${w.order.id}/quote`).send({ lines: [{ inventoryItemId: w.item1.id, quantity: 2 }] }),
      await w.p2.get(`/api/organizations/${other}/reports/summary`),
    ]) {
      expect(res.status, label(res)).toBe(403);
      expect(res.body.data).toBeUndefined();
    }
    // Through its own address, naming the other pharmacy's records: they do not exist there.
    for (const res of [
      await w.p2.patch(`/api/organizations/${own}/inventory/${w.item1.id}`).send({ price: 1 }),
      await w.p2.post(`/api/organizations/${own}/inventory/${w.item1.id}/stock`).send(stockChange),
      await w.p2.get(`/api/organizations/${own}/inventory/${w.item1.id}/movements`),
      await w.p2.get(`/api/organizations/${own}/orders/${w.order.id}`),
      await w.p2.post(`/api/organizations/${own}/orders/${w.order.id}/quote`).send({ lines: [{ inventoryItemId: w.item2.id, quantity: 2 }] }),
      await w.p2.post(`/api/organizations/${own}/orders/${w.order.id}/reject`).send({ reason: 'Synthetic attack' }),
    ]) {
      expect(denied(res), label(res)).toBe(true);
    }
    const ownList = await w.p2.get(`/api/organizations/${own}/orders`);
    expect(ownList.status).toBe(200);
    expect(JSON.stringify(ownList.body)).not.toContain(w.order.id);
    // The rightful pharmacy still sees everything unchanged.
    expect((await w.p1.get(`/api/organizations/${other}/inventory/${w.item1.id}/movements`)).status).toBe(200);
    expect((await w.p1.get(`/api/organizations/${other}/orders/${w.order.id}`)).status).toBe(200);
    const item = await InventoryItem.findById(w.item1.id).lean();
    expect([item.quantity, item.priceMinor]).toEqual([50, 200]);
    expect((await PharmacyOrder.findById(w.order.id).lean()).status).toBe('requested');
  });

  it("hospital staff cannot reach another hospital's information", async () => {
    const other = w.hospital1._id;
    for (const path of ['', '/staff', '/appointments', '/affiliations']) expect((await w.h1.get(`/api/organizations/${other}${path}`)).status, `owner reads ${path}`).toBe(200);
    for (const res of [
      await w.h2.get(`/api/organizations/${other}`),
      await w.h2.get(`/api/organizations/${other}/staff`),
      await w.h2.get(`/api/organizations/${other}/appointments`),
      await w.h2.get(`/api/organizations/${other}/affiliations`),
      await w.h2.get(`/api/organizations/${other}/audit-logs`),
      await w.h2.patch(`/api/organizations/${other}/profile`).send({ description: 'Synthetic attack' }),
      await w.h2.patch(`/api/organizations/${other}/hospital-details`).send({ services: ['Synthetic attack'] }),
      await w.h2.post(`/api/organizations/${other}/staff/invitations`).send({ email: 'intruder@example.test', role: 'staff' }),
    ]) {
      expect(res.status, label(res)).toBe(403);
      expect(res.body.data).toBeUndefined();
    }
  });

  it('unverified, suspended and unrelated doctors cannot issue prescriptions, and nobody else can either', async () => {
    const body = { items: [{ name: 'Synthetic medicine', dose: '1 tablet', frequency: 'Once daily', durationDays: 3 }], attest: true };
    const unverifiedAppt = await appointmentFor(w.patientB, w.unverified);
    expect((await w.du.post(`/api/appointments/${unverifiedAppt._id}/prescriptions`).send(body)).body.error.code).toBe('DOCTOR_NOT_VERIFIED');
    const unrelated = await w.d2.post(`/api/appointments/${w.appointment._id}/prescriptions`).send(body);
    expect(denied(unrelated), label(unrelated)).toBe(true);
    expect((await w.a.post(`/api/appointments/${w.appointment._id}/prescriptions`).send(body)).status).toBe(403);
    expect((await w.counter.post(`/api/appointments/${w.appointment._id}/prescriptions`).send(body)).status).toBe(403);
    for (const res of [
      await w.d2.post(`/api/prescriptions/${w.prescription.id}/amend`).send({ ...body, reason: 'Synthetic attack' }),
      await w.d2.post(`/api/prescriptions/${w.prescription.id}/revoke`).send({ reason: 'Synthetic attack' }),
    ]) {
      expect(denied(res), label(res)).toBe(true);
    }
    expect((await w.a.post(`/api/prescriptions/${w.prescription.id}/revoke`).send({ reason: 'Synthetic attack' })).status).toBe(403);
    expect((await w.a.get(`/api/prescriptions/${w.prescription.id}`)).body.data.status).toBe('active');

    // A doctor suspended after verification loses the right at once.
    const suspendedDoctor = await createDoctor({ name: 'Synthetic Suspended Doctor' });
    const sd = await login(suspendedDoctor.user.email);
    const appt = await appointmentFor(w.patientB, suspendedDoctor);
    expect((await w.admin.post(`/api/admin/verifications/practitioners/${suspendedDoctor.profile._id}/decision`).send({ decision: 'suspend', notes: 'Synthetic test' })).status).toBe(200);
    expect((await sd.post(`/api/appointments/${appt._id}/prescriptions`).send(body)).body.error.code).toBe('DOCTOR_NOT_VERIFIED');
  });

  it('only Super Admins can use administrator routes, whatever the path', async () => {
    const profileBefore = (await PractitionerProfile.findById(w.unverified.profile._id).lean()).verificationStatus;
    const paths = [
      ['get', '/api/admin/stats'],
      ['get', '/api/admin/users'],
      ['patch', `/api/admin/users/${w.patientB._id}/status`],
      ['get', '/api/admin/verifications'],
      ['post', `/api/admin/verifications/practitioners/${w.unverified.profile._id}/decision`],
      ['get', '/api/admin/organizations'],
      ['get', '/api/admin/audit-logs'],
      ['get', '/api/admin/symptom-rules'],
      ['get', '/api/admin/content'],
      ['post', '/api/admin/content'],
      ['get', '/api/admin/announcements'],
      ['post', '/api/admin/announcements'],
      ['get', '/api/admin/system'],
      ['post', '/api/admin/system/test-email'],
      ['get', '/api/admin/medicines'],
      ['get', '/api/admin/emergency-contacts'],
      ['get', '/api/admin/not-a-real-route'],
    ];
    const attempt = { decision: 'verify', notes: 'Synthetic attack', status: 'suspended', reason: 'Synthetic attack' };
    for (const [who, api] of [['patient', w.a], ['doctor', w.d1], ['pharmacy owner', w.p1], ['hospital owner', w.h1], ['pharmacy staff', w.counter]]) {
      for (const [method, path] of paths) {
        const res = await api[method](path).send(attempt);
        expect(res.status, `${who} ${method} ${path}`).toBe(403);
        expect(res.body.error.code).toBe('ROLE_REQUIRED');
      }
    }
    const visitor = await anon();
    for (const [method, path] of paths) expect((await visitor[method](path)).status, `${method} ${path}`).toBe(401);
    // The routes are real: a Super Admin reaches every listed page.
    for (const [method, path] of paths) {
      if (method === 'get' && !path.includes('not-a-real-route')) expect((await w.admin.get(path)).status, path).toBe(200);
    }
    expect((await PractitionerProfile.findById(w.unverified.profile._id).lean()).verificationStatus).toBe(profileBefore);
    expect((await User.findById(w.patientB._id).lean()).status).toBe('active');
  });

  it('uploaded documents open only for the people allowed to see them', async () => {
    const recordUrl = w.record.file.url;
    const visitor = await anon();
    const status = async (api, url) => (await api.get(url)).status;

    // Medical record: the patient, and a doctor only while the patient shares records. Never administrators.
    expect(await status(w.a, recordUrl)).toBe(200);
    expect(await status(w.b, recordUrl)).toBe(403);
    expect(await status(w.d2, recordUrl)).toBe(403);
    expect(await status(w.admin, recordUrl)).toBe(403);
    expect(await status(visitor, recordUrl)).toBe(401);
    // Expense receipt: the patient only, even for a doctor the patient shares records with.
    const grant = await w.a.post('/api/patients/me/consents').send({ practitionerProfileId: String(w.doctor1.profile._id), scopes: ['records'], expiresInDays: 1 });
    expect(grant.status).toBe(201);
    expect(await status(w.d1, recordUrl)).toBe(200);
    expect(await status(w.d2, recordUrl)).toBe(403);
    expect(await status(w.a, w.receiptUrl)).toBe(200);
    for (const api of [w.b, w.d1, w.admin]) expect(await status(api, w.receiptUrl)).toBe(403);
    expect(await status(visitor, w.receiptUrl)).toBe(401);
    expect((await w.a.delete(`/api/patients/me/consents/${grant.body.data.id}`)).status).toBe(204);
    expect(await status(w.d1, recordUrl)).toBe(403);

    // Organisation licence: its profile managers and administrators (audited), nobody else.
    expect(await status(w.p1, w.licenceUrl)).toBe(200);
    for (const api of [w.p2, w.counter, w.a, w.d1]) expect(await status(api, w.licenceUrl)).toBe(403);
    expect(await status(w.admin, w.licenceUrl)).toBe(200);
    // Doctor's registration certificate: the doctor and administrators.
    expect(await status(w.d1, w.credentialUrl)).toBe(200);
    for (const api of [w.d2, w.a, w.p1]) expect(await status(api, w.credentialUrl)).toBe(403);
    expect(await status(w.admin, w.credentialUrl)).toBe(200);
    const audit = await w.admin.get('/api/admin/audit-logs?action=admin.document.view');
    expect(audit.body.data.length).toBeGreaterThanOrEqual(2);
    // Public photos open for anyone; unknown and malformed ids are refused cleanly.
    expect(await status(visitor, w.photoUrl)).toBe(200);
    expect(await status(w.a, `/api/files/${UNKNOWN_ID}`)).toBe(404);
    expect(await status(w.a, '/api/files/not-an-id')).toBe(400);
  });

  it('organisation checks: wrong organisation type, missing staff permission, suspended organisations and bad ids', async () => {
    const { org: hospital, owner: hospitalOwner } = await createOrganization({ type: 'hospital', name: 'Synthetic Check Hospital' });
    const { org: pharmacy, owner: pharmacyOwner } = await createOrganization({ type: 'pharmacy', name: 'Synthetic Check Pharmacy' });
    const hospitalAdmin = await login(hospitalOwner.email);
    const pharmacyAdmin = await login(pharmacyOwner.email);
    const errorCode = async (req) => (await req).body.error?.code;

    // A hospital cannot use pharmacy features, even its own administrator.
    expect(await errorCode(hospitalAdmin.get(`/api/organizations/${hospital._id}/inventory`))).toBe('WRONG_ORG_TYPE');
    expect(await errorCode(hospitalAdmin.get(`/api/organizations/${hospital._id}/orders`))).toBe('WRONG_ORG_TYPE');
    // Counter staff may sell but not dispense, manage staff or read the audit log.
    expect(await errorCode(w.counter.get(`/api/organizations/${w.pharmacy1._id}/staff`))).toBe('ORG_PERMISSION_REQUIRED');
    expect(await errorCode(w.counter.get(`/api/organizations/${w.pharmacy1._id}/audit-logs`))).toBe('ORG_PERMISSION_REQUIRED');
    expect(await errorCode(w.counter.post(`/api/organizations/${w.pharmacy1._id}/orders/${w.order.id}/dispense`).send({}))).toBe('ORG_PERMISSION_REQUIRED');
    expect((await w.counter.get(`/api/organizations/${w.pharmacy1._id}/inventory`)).status).toBe(200);
    // Malformed and unknown organisation ids are simply not found.
    expect((await pharmacyAdmin.get('/api/organizations/not-an-id/inventory')).status).toBe(404);
    expect((await pharmacyAdmin.get(`/api/organizations/${UNKNOWN_ID}/inventory`)).status).toBe(404);

    // A suspended organisation can still read its records but can no longer change anything.
    expect((await w.admin.post(`/api/admin/verifications/organizations/${pharmacy._id}/decision`).send({ decision: 'suspend', notes: 'Synthetic test' })).status).toBe(200);
    expect((await pharmacyAdmin.get(`/api/organizations/${pharmacy._id}/inventory`)).status).toBe(200);
    expect(await errorCode(pharmacyAdmin.post(`/api/organizations/${pharmacy._id}/inventory`).send({ medicineId: String(w.medicine._id), unit: 'tablet', quantity: 1 }))).toBe('ORG_SUSPENDED');
    expect(await errorCode(pharmacyAdmin.patch(`/api/organizations/${pharmacy._id}/profile`).send({ description: 'Synthetic' }))).toBe('ORG_SUSPENDED');
    // Refusals of non-members are written to the audit log.
    const denials = await w.admin.get('/api/admin/audit-logs?action=org.access.denied');
    expect(denials.body.data.length).toBeGreaterThan(0);
  });

  it("identifiers sent in a request cannot move data into another organisation or borrow another patient's prescription", async () => {
    // An "organization" field in the body is ignored: the item belongs to the pharmacy in the URL.
    const created = await w.p2.post(`/api/organizations/${w.pharmacy2._id}/inventory`).send({ medicineId: String(w.medicine._id), unit: 'strip', price: 4, quantity: 5, organization: String(w.pharmacy1._id) });
    expect(created.status).toBe(201);
    expect(String((await InventoryItem.findById(created.body.data.id).lean()).organization)).toBe(String(w.pharmacy2._id));
    // Query parameters cannot widen a list to another organisation.
    const list = await w.p1.get(`/api/organizations/${w.pharmacy1._id}/inventory?organization=${w.pharmacy2._id}`);
    expect(list.status).toBe(200);
    expect(list.body.data.map((i) => i.id)).toEqual([w.item1.id]);

    const ordersBefore = await PharmacyOrder.countDocuments();
    // Ordering from pharmacy 1 with pharmacy 2's stock.
    const mixed = await w.b.post('/api/patients/me/orders').send({ pharmacyId: String(w.pharmacy1._id), items: [{ inventoryItemId: w.item2.id, quantity: 1 }], contactPhone: '+9779800000002' });
    expect(mixed.status).toBe(400);
    expect(JSON.stringify(mixed.body.error)).toContain('This product is not available at this pharmacy.');
    // Ordering with another patient's prescription.
    const borrowed = await w.b.post('/api/patients/me/orders').send({ pharmacyId: String(w.pharmacy1._id), prescriptionId: w.prescription.id, items: [], contactPhone: '+9779800000002' });
    expect(borrowed.status).toBe(404);
    expect(borrowed.body.error.message).toBe('Prescription not found');
    expect(await PharmacyOrder.countDocuments()).toBe(ordersBefore);
    // Accepting an invitation addressed to someone else.
    const invite = await w.p1.post(`/api/organizations/${w.pharmacy1._id}/staff/invitations`).send({ email: w.patientA.email, role: 'staff' });
    expect(invite.status).toBe(201);
    for (const res of [await w.p2.post(`/api/memberships/${invite.body.data.id}/accept`), await w.b.post(`/api/memberships/${invite.body.data.id}/accept`)]) {
      expect(denied(res), label(res)).toBe(true);
    }
    expect(JSON.stringify((await w.a.get('/api/memberships/invitations')).body)).toContain(invite.body.data.id);
  });
});

describe('Input handling and transport security', () => {
  beforeAll(async () => {
    await getApp();
    await resetDatabase();
  });

  it('strips operator and prototype keys, so they can neither inject queries nor grant roles', async () => {
    const visitor = await anon();
    const res = await visitor
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"name":"Synthetic Person","email":"proto.test@example.test","phone":"9800000009","password":"Synthetic-Passw0rd","acceptTerms":true,"roles":["super_admin"],"__proto__":{"roles":["super_admin"]},"constructor":{"prototype":{"isAdmin":true}}}');
    expect(res.status).toBe(201);
    const user = await User.findOne({ email: 'proto.test@example.test' }).lean();
    expect(user.roles).toEqual(['patient']);
    expect({}.roles).toBeUndefined();
    expect({}.isAdmin).toBeUndefined();

    // An operator object where a value belongs is refused, not run as a query.
    const injected = await visitor.post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(injected.status).toBe(400);
    // Express 5 parses query strings flat: "q[$ne]" is just an unknown parameter.
    const search = await visitor.get('/api/medicines?q[$ne]=x&status[$ne]=draft');
    expect(search.status).toBe(200);
  });

  it('answers malformed JSON, oversized bodies and unknown routes in the standard error format', async () => {
    const visitor = await anon();
    const bad = await visitor.post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": "x@example.test", ');
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({ code: 'BAD_JSON' });
    expect(bad.body.error.requestId).toBeTruthy();

    const big = await visitor.post('/api/auth/login').set('Content-Type', 'application/json').send(JSON.stringify({ email: 'x@example.test', password: 'a'.repeat(300_000) }));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const missing = await visitor.get('/api/no-such-thing');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    expect(JSON.stringify(missing.body)).not.toMatch(/at .*\.js:\d+/); // no stack traces
  });

  it('sends security headers and allows browser calls only from the configured web app', async () => {
    const visitor = await anon();
    const res = await visitor.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(res.headers['strict-transport-security']).toBeTruthy();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-powered-by']).toBeUndefined();

    const allowed = await visitor.options('/api/auth/login').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const foreign = await visitor.options('/api/auth/login').set('Origin', 'https://attacker.example').set('Access-Control-Request-Method', 'POST');
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });
});
