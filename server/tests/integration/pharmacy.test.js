import { beforeEach, describe, expect, it } from 'vitest';
import { addMember, anon, createAdmin, createDoctor, createOrganization, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { DoctorAffiliation } from '../../src/modules/affiliations/affiliation.model.js';
import { Medicine } from '../../src/modules/medicines/medicine.model.js';
import { InventoryItem, StockMovement } from '../../src/modules/inventory/inventory.model.js';
import { PharmacyOrder } from '../../src/modules/orders/pharmacyOrder.model.js';
import { Prescription } from '../../src/modules/prescriptions/prescription.model.js';
import { expireStaleOrders } from '../../src/modules/orders/orders.service.js';

const SOURCE = { name: 'Test reference (synthetic)', url: 'https://example.test/reference' };

async function medicine(overrides = {}) {
  return Medicine.create({ genericName: 'Paracetamol', strength: '500 mg', form: 'tablet', requiresPrescription: false, status: 'published', sources: [SOURCE], ...overrides });
}

/** A pharmacy with an org admin (owner) and a pharmacist and a staff member, all signed in. */
async function pharmacyWithStaff(opts = {}) {
  const { org, owner } = await createOrganization({ type: 'pharmacy', ...opts });
  const pharmacist = await createUser({ name: 'Pharmacist Sita' });
  const staff = await createUser({ name: 'Counter Staff' });
  await addMember(org, pharmacist, 'pharmacist');
  await addMember(org, staff, 'staff');
  return { org, owner: await login(owner.email), pharmacist: await login(pharmacist.email), staff: await login(staff.email) };
}

async function stock(api, org, medicineDoc, body = {}) {
  const res = await api.post(`/api/organizations/${org._id}/inventory`).send({ medicineId: String(medicineDoc._id), unit: 'tablet', price: 2.5, quantity: 100, lowStockThreshold: 10, ...body });
  expect(res.status).toBe(201);
  return res.body.data;
}

async function prescriptionFor(patient, items) {
  const doctor = await createDoctor({ name: 'Dr. Hari' });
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
  const d = await login(doctor.user.email);
  const res = await d.post(`/api/appointments/${appt._id}/prescriptions`).send({ items, attest: true });
  expect(res.status).toBe(201);
  return { rx: res.body.data, doctorApi: d };
}

describe('Public directory', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('lists only verified hospitals and pharmacies, with public fields only', async () => {
    const { org: hospital } = await createOrganization({ type: 'hospital', name: 'Bagmati Teaching Hospital' });
    await createOrganization({ type: 'hospital', name: 'Unverified Clinic', verified: false });
    const { org: pharmacy } = await createOrganization({ type: 'pharmacy', name: 'Thamel Pharmacy', location: [85.31, 27.715] });
    const doctor = await createDoctor({ name: 'Dr. Asha', specialization: 'Cardiology' });
    await DoctorAffiliation.create({ organization: hospital._id, practitioner: doctor.user._id, practitionerProfile: doctor.profile._id, status: 'active', initiatedBy: 'organization', department: 'Cardiology' });

    const api = await anon();
    const list = await api.get('/api/hospitals');
    expect(list.status).toBe(200);
    expect(list.body.data.map((h) => h.name)).toEqual(['Bagmati Teaching Hospital']);
    expect(list.body.data[0]).not.toHaveProperty('verificationNotes');
    expect(list.body.data[0]).not.toHaveProperty('registrationNumber');
    expect(list.body.data[0].details.emergency.available).toBe(true);

    const near = await api.get('/api/pharmacies?lat=27.7172&lng=85.324&radiusKm=5');
    expect(near.body.data[0]).toMatchObject({ name: 'Thamel Pharmacy' });
    expect(near.body.data[0].distanceMeters).toBeGreaterThan(0);
    expect((await api.get('/api/pharmacies?lat=27.7')).status).toBe(400); // lat without lng

    const profile = await api.get(`/api/hospitals/${hospital._id}`);
    expect(profile.body.data.doctors).toEqual([expect.objectContaining({ displayName: 'Dr. Asha', department: 'Cardiology' })]);
    expect((await api.get(`/api/hospitals/${pharmacy._id}`)).status).toBe(404); // wrong type
    expect((await api.get(`/api/pharmacies/${pharmacy._id}`)).body.data.details.licenseNumber).toBe('DDA-1');
  });
});

describe('Medicine database', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('only administrators publish, publishing needs a source, and the public sees published entries only', async () => {
    const admin = await login((await createAdmin()).email);
    const draft = await admin.post('/api/admin/medicines').send({ genericName: 'Amoxicillin', strength: '500 mg', form: 'capsule' });
    expect(draft.status).toBe(201);
    expect(draft.body.data).toMatchObject({ status: 'draft', requiresPrescription: true, name: 'Amoxicillin 500 mg capsule' });
    const id = draft.body.data.id;

    const api = await anon();
    expect((await api.get('/api/medicines?q=amox')).body.data).toEqual([]);
    expect((await api.get(`/api/medicines/${id}`)).status).toBe(404);

    const noSource = await admin.patch(`/api/admin/medicines/${id}`).send({ status: 'published' });
    expect(noSource.status).toBe(400);
    expect(noSource.body.error.details[0].path).toBe('sources');
    const published = await admin.patch(`/api/admin/medicines/${id}`).send({ status: 'published', sources: [SOURCE] });
    expect(published.status).toBe(200);
    expect((await api.get('/api/medicines?q=amox')).body.data.map((m) => m.name)).toEqual(['Amoxicillin 500 mg capsule']);
    expect((await api.get('/api/medicines?prescription=otc')).body.data).toEqual([]);

    expect((await admin.post('/api/admin/medicines').send({ genericName: 'amoxicillin', strength: '500mg', form: 'capsule' })).body.error.code).toBe('MEDICINE_EXISTS');
    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.post('/api/admin/medicines').send({ genericName: 'X', form: 'tablet' })).status).toBe(403);

    // A controlled medicine always needs a prescription, whatever the request says.
    const controlled = await admin.post('/api/admin/medicines').send({ genericName: 'Morphine', strength: '10 mg', form: 'tablet', controlled: true, requiresPrescription: false });
    expect(controlled.body.data).toMatchObject({ controlled: true, requiresPrescription: true });
    const otcMed = await admin.post('/api/admin/medicines').send({ genericName: 'Oral rehydration salts', form: 'sachet', requiresPrescription: false });
    expect((await admin.patch(`/api/admin/medicines/${otcMed.body.data.id}`).send({ controlled: true })).body.data.requiresPrescription).toBe(true);
  });

  it('pharmacies can suggest missing medicines, which stay drafts for review', async () => {
    const { org, staff } = await pharmacyWithStaff();
    const res = await staff.post(`/api/organizations/${org._id}/inventory/medicine-suggestions`).send({ genericName: 'Zinc sulfate', strength: '20 mg', form: 'tablet', note: 'Often asked for' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('draft');
    expect((await staff.post(`/api/organizations/${org._id}/inventory/medicine-suggestions`).send({ genericName: 'zinc sulfate', strength: '20 mg', form: 'tablet' })).body.error.code).toBe('MEDICINE_ALREADY_SUGGESTED');
    const admin = await login((await createAdmin()).email);
    const pending = await admin.get('/api/admin/medicines?suggested=true');
    expect(pending.body.data[0]).toMatchObject({ genericName: 'Zinc sulfate', suggestedBy: expect.objectContaining({ organizationName: org.name }) });
  });
});

describe('Pharmacy inventory', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('keeps stock per pharmacy, never below zero, with a movement history', async () => {
    const para = await medicine();
    const { org, staff } = await pharmacyWithStaff();
    const item = await stock(staff, org, para, { brandName: 'Cetamol' });
    expect(item).toMatchObject({ quantity: 100, price: 2.5, stockLevel: 'in_stock', medicineName: 'Paracetamol 500 mg tablet' });
    expect((await staff.post(`/api/organizations/${org._id}/inventory`).send({ medicineId: String(para._id), unit: 'tablet', brandName: 'cetamol' })).body.error.code).toBe('INVENTORY_ITEM_EXISTS');
    const draftMed = await medicine({ genericName: 'Draft medicine', status: 'draft', sources: [] });
    expect((await staff.post(`/api/organizations/${org._id}/inventory`).send({ medicineId: String(draftMed._id) })).status).toBe(400);

    const base = `/api/organizations/${org._id}/inventory/${item.id}`;
    expect((await staff.post(`${base}/stock`).send({ type: 'damaged', change: -95 })).body.data).toMatchObject({ quantity: 5, stockLevel: 'low' });
    const tooMuch = await staff.post(`${base}/stock`).send({ type: 'damaged', change: -6 });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await staff.post(`${base}/stock`).send({ type: 'restock', change: -1 })).status).toBe(400); // sign must match type
    expect((await staff.post(`${base}/stock`).send({ type: 'adjustment', change: 3 })).status).toBe(400); // reason required
    expect((await staff.post(`${base}/stock`).send({ type: 'restock', change: 50, batchNumber: 'B-77', expiresOn: '2030-01-31' })).body.data.quantity).toBe(55);
    const moves = await staff.get(`${base}/movements`);
    expect(moves.body.data.map((m) => [m.type, m.change, m.quantityAfter])).toEqual([['restock', 50, 55], ['damaged', -95, 5], ['initial', 100, 100]]);
    expect(moves.body.data[0].actor.name).toBe('Counter Staff');

    // Another pharmacy, a hospital, and outsiders cannot touch it.
    const other = await pharmacyWithStaff();
    expect((await other.staff.patch(`/api/organizations/${other.org._id}/inventory/${item.id}`).send({ price: 1 })).status).toBe(404);
    expect((await other.staff.get(`/api/organizations/${org._id}/inventory`)).status).toBe(403);
    const { org: hospital, owner } = await createOrganization({ type: 'hospital' });
    expect((await (await login(owner.email)).get(`/api/organizations/${hospital._id}/inventory`)).body.error.code).toBe('WRONG_ORG_TYPE');
  });

  it('makes staff write off expired stock before a new batch can make it look sellable', async () => {
    const para = await medicine();
    const { org, staff } = await pharmacyWithStaff();
    const base = `/api/organizations/${org._id}/inventory`;
    const item = await stock(staff, org, para, { quantity: 8, batchNumber: 'OLD-1', expiresOn: '2030-01-31' });
    await InventoryItem.updateOne({ _id: item.id }, { expiresOn: new Date(Date.now() - 86_400_000) }); // the batch has since expired
    expect((await staff.get(`${base}/summary`)).body.data.expired).toBe(1);
    expect((await staff.get(`${base}?filter=expired`)).body.data.map((i) => i.id)).toEqual([item.id]);

    const batch = { type: 'restock', change: 20, batchNumber: 'NEW-2', expiresOn: '2031-06-30' };
    const refused = await staff.post(`${base}/${item.id}/stock`).send(batch);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('EXPIRED_STOCK_ON_HAND');
    expect((await InventoryItem.findById(item.id).lean()).quantity).toBe(8);

    expect((await staff.post(`${base}/${item.id}/stock`).send({ type: 'expired', change: -8 })).body.data.quantity).toBe(0);
    expect((await staff.get(`${base}/summary`)).body.data.expired).toBe(0); // written off: the alert clears
    expect((await staff.get(`${base}?filter=expired`)).body.data).toEqual([]);
    const restocked = (await staff.post(`${base}/${item.id}/stock`).send(batch)).body.data;
    expect(restocked).toMatchObject({ quantity: 20, stockLevel: 'in_stock', batchNumber: 'NEW-2' });
    expect(new Date(restocked.expiresOn).toISOString().slice(0, 10)).toBe('2031-06-30');
  });

  it('shows public availability only for verified pharmacies with current stock, cheapest first', async () => {
    const para = await medicine();
    const a = await pharmacyWithStaff({ name: 'Pharmacy A' });
    const b = await pharmacyWithStaff({ name: 'Pharmacy B', location: [85.33, 27.72] });
    const c = await pharmacyWithStaff({ name: 'Unverified C', verified: false });
    await stock(a.staff, a.org, para, { price: 3 });
    const bItem = await stock(b.staff, b.org, para, { price: 2 });
    await stock(c.staff, c.org, para, { price: 1 });
    const api = await anon();

    let avail = await api.get(`/api/medicines/${para._id}/availability`);
    expect(avail.body.data.items.map((i) => [i.pharmacy.name, i.price])).toEqual([['Pharmacy B', 2], ['Pharmacy A', 3]]);
    expect(avail.body.data.summary).toMatchObject({ pharmacies: 2, lowestPrice: 2, highestPrice: 3, sortedBy: 'price' });
    expect(avail.body.data.items[0]).not.toHaveProperty('quantity');
    // Patients see when each price was set, separately from stock updates.
    expect(Date.now() - new Date(avail.body.data.items[0].priceUpdatedAt).getTime()).toBeLessThan(60_000);

    // One pharmacy's public stock can be looked up by product (used to preselect it in an order).
    await stock(b.staff, b.org, await medicine({ genericName: 'Cetirizine', strength: '10 mg' }), { price: 4 });
    const one = await api.get(`/api/pharmacies/${b.org._id}/stock?item=${bItem.id}`);
    expect(one.body.data.map((r) => r.itemId)).toEqual([bItem.id]);
    expect((await api.get(`/api/pharmacies/${b.org._id}/stock`)).body.data).toHaveLength(2);
    expect((await api.get(`/api/pharmacies/${b.org._id}/stock?item=not-an-id`)).status).toBe(400);

    // Out of stock or expired stock disappears.
    await b.staff.post(`/api/organizations/${b.org._id}/inventory/${bItem.id}/stock`).send({ type: 'damaged', change: -100 });
    avail = await api.get(`/api/medicines/${para._id}/availability`);
    expect(avail.body.data.items.map((i) => i.pharmacy.name)).toEqual(['Pharmacy A']);

    // Suspending a pharmacy removes it at once (the copy on each item is kept in sync).
    const admin = await login((await createAdmin()).email);
    const suspend = await admin.post(`/api/admin/verifications/organizations/${a.org._id}/decision`).send({ decision: 'suspend', notes: 'Licence under review' });
    expect(suspend.status).toBe(200);
    expect((await api.get(`/api/medicines/${para._id}/availability`)).body.data.items).toEqual([]);
    expect((await InventoryItem.findOne({ organization: a.org._id }).lean()).pharmacy.verified).toBe(false);
  });
});

describe('Pharmacy orders', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  async function scenario() {
    const amox = await medicine({ genericName: 'Amoxicillin', strength: '500 mg', form: 'capsule', requiresPrescription: true });
    const para = await medicine();
    const ph = await pharmacyWithStaff({ name: 'Kathmandu Pharmacy' });
    const amoxItem = await stock(ph.staff, ph.org, amox, { unit: 'capsule', price: 12, quantity: 30 });
    const paraItem = await stock(ph.staff, ph.org, para, { price: 2 });
    const patientUser = await createUser({ roles: ['patient'], name: 'Maya Patient' });
    const patient = await login(patientUser.email);
    const { rx, doctorApi } = await prescriptionFor(patientUser, [
      { name: 'Amoxicillin', strength: '500 mg', form: 'capsule', dose: '1 capsule', frequency: 'three times a day', durationDays: 5, quantity: '15 capsules' },
    ]);
    return { ...ph, amox, para, amoxItem, paraItem, patientUser, patient, rx, doctorApi };
  }

  it('runs request → quote → confirm → dispense, with prescription checks, permissions and stock removal', async () => {
    const s = await scenario();
    const created = await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), prescriptionId: s.rx.id, items: [{ inventoryItemId: s.paraItem.id, quantity: 10 }], contactPhone: '9800000002' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ status: 'requested', referenceCode: expect.stringMatching(/^ORD-/), prescriptionId: s.rx.id });
    const orderId = created.body.data.id;
    const orgBase = `/api/organizations/${s.org._id}/orders/${orderId}`;

    // A second open order for the same prescription is refused.
    expect((await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), prescriptionId: s.rx.id, contactPhone: '9800000002' })).body.error.code).toBe('PRESCRIPTION_ALREADY_ORDERED');

    // The pharmacy sees the attached prescription, and the patient can see that it was viewed.
    const view = await s.staff.get(orgBase);
    expect(view.status).toBe(200);
    expect(view.body.data.prescription).toMatchObject({ id: s.rx.id, integrityOk: true });
    expect(view.body.data.patient.name).toBe('Maya Patient');
    const log = await s.patient.get('/api/patients/me/access-log');
    expect(log.body.data.some((e) => e.action === 'prescription.view')).toBe(true);

    // Prescription-only products must be matched to a prescribed line by the pharmacy.
    const unmatched = await s.staff.post(`${orgBase}/quote`).send({ lines: [{ inventoryItemId: s.amoxItem.id, quantity: 15 }] });
    expect(unmatched.status).toBe(400);
    expect(unmatched.body.error.details[0].path).toBe('lines.0.prescriptionLine');
    expect((await s.staff.post(`${orgBase}/quote`).send({ lines: [{ inventoryItemId: s.amoxItem.id, quantity: 31, prescriptionLine: 0 }] })).body.error.code).toBe('INSUFFICIENT_STOCK');
    const quoted = await s.staff.post(`${orgBase}/quote`).send({
      lines: [
        { inventoryItemId: s.amoxItem.id, quantity: 15, prescriptionLine: 0 },
        { inventoryItemId: s.paraItem.id, quantity: 10 },
      ],
      note: 'Please bring the original prescription.',
    });
    expect(quoted.status).toBe(200);
    expect(quoted.body.data).toMatchObject({ status: 'quoted', subtotal: 200, total: 200 });

    // Patient confirms; counter staff may prepare but only a pharmacist may dispense.
    expect((await s.patient.post(`/api/patients/me/orders/${orderId}/confirm`)).body.data.status).toBe('confirmed');
    expect((await s.staff.post(`${orgBase}/status`).send({ status: 'ready' })).body.data.status).toBe('ready');
    const denied = await s.staff.post(`${orgBase}/dispense`).send({});
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('ORG_PERMISSION_REQUIRED');

    const [first, second] = await Promise.all([s.pharmacist.post(`${orgBase}/dispense`).send({ amountPaid: 200 }), s.pharmacist.post(`${orgBase}/dispense`).send({ amountPaid: 200 })]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const done = first.status === 200 ? first : second;
    expect(done.body.data).toMatchObject({ status: 'dispensed', dispensedByName: 'Pharmacist Sita', amountPaid: 200 });

    expect((await InventoryItem.findById(s.amoxItem.id).lean()).quantity).toBe(15);
    expect((await InventoryItem.findById(s.paraItem.id).lean()).quantity).toBe(90);
    expect(await StockMovement.countDocuments({ order: orderId, type: 'dispensed' })).toBe(2);

    const report = await s.owner.get(`/api/organizations/${s.org._id}/reports/summary`);
    expect(report.status).toBe(200);
    expect(report.body.data.dispensed).toMatchObject({ orders: 1, revenue: 200, withPrescription: 1 });
    expect(report.body.data.topProducts.map((t) => t.units)).toEqual([15, 10]);
    expect((await s.staff.get(`/api/organizations/${s.org._id}/reports/summary`)).status).toBe(403);
  });

  it('refuses prescription-only or controlled products without a prescription, and blocks revoked prescriptions at dispensing', async () => {
    const s = await scenario();
    const otc = await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), items: [{ inventoryItemId: s.amoxItem.id, quantity: 5 }], contactPhone: '9800000002' });
    expect(otc.status).toBe(400);
    expect(otc.body.error.details[0].message).toMatch(/needs a prescription/);

    const morphine = await medicine({ genericName: 'Morphine', strength: '10 mg', form: 'tablet', requiresPrescription: true, controlled: true });
    const controlledItem = await stock(s.staff, s.org, morphine, { quantity: 10 });
    const c = await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), items: [{ inventoryItemId: controlledItem.id, quantity: 1 }], contactPhone: '9800000002' });
    expect(c.body.error.details[0].message).toMatch(/controlled medicine/);

    const created = await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), prescriptionId: s.rx.id, contactPhone: '9800000002' });
    const orgBase = `/api/organizations/${s.org._id}/orders/${created.body.data.id}`;
    expect((await s.staff.post(`${orgBase}/quote`).send({ lines: [{ inventoryItemId: controlledItem.id, quantity: 1, prescriptionLine: 0 }] })).body.error.details[0].message).toMatch(/controlled/);
    await s.staff.post(`${orgBase}/quote`).send({ lines: [{ inventoryItemId: s.amoxItem.id, quantity: 15, prescriptionLine: 0 }] });
    await s.patient.post(`/api/patients/me/orders/${created.body.data.id}/confirm`);

    // The doctor revokes the prescription before it is handed over.
    expect((await s.doctorApi.post(`/api/prescriptions/${s.rx.id}/revoke`).send({ reason: 'Wrong medicine prescribed' })).status).toBe(200);
    const blocked = await s.pharmacist.post(`${orgBase}/dispense`).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('PRESCRIPTION_REVOKED');
    expect((await InventoryItem.findById(s.amoxItem.id).lean()).quantity).toBe(30); // nothing removed
    const order = await PharmacyOrder.findById(created.body.data.id).lean();
    expect(order.status).toBe('confirmed');
    expect(order.dispensingStartedAt).toBeUndefined();
    expect((await s.pharmacist.post(`${orgBase}/reject`).send({ reason: 'Prescription was revoked by the doctor' })).body.data.status).toBe('rejected');
  });

  it('expires quotes that are not confirmed in time, and keeps orders private to their patient and pharmacy', async () => {
    const s = await scenario();
    const created = await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), items: [{ inventoryItemId: s.paraItem.id, quantity: 2 }], contactPhone: '9800000002' });
    const id = created.body.data.id;
    await s.staff.post(`/api/organizations/${s.org._id}/orders/${id}/quote`).send({ lines: [{ inventoryItemId: s.paraItem.id, quantity: 2 }], validHours: 1 });
    await PharmacyOrder.updateOne({ _id: id }, { $set: { quoteExpiresAt: new Date(Date.now() - 1000) } });
    expect((await s.patient.post(`/api/patients/me/orders/${id}/confirm`)).body.error.code).toBe('QUOTE_EXPIRED');
    expect(await expireStaleOrders()).toBe(1);
    expect((await s.patient.get(`/api/patients/me/orders/${id}`)).body.data.status).toBe('expired');

    const stranger = await login((await createUser({ roles: ['patient'] })).email);
    expect((await stranger.get(`/api/patients/me/orders/${id}`)).status).toBe(404);
    const other = await pharmacyWithStaff();
    expect((await other.staff.get(`/api/organizations/${other.org._id}/orders/${id}`)).status).toBe(404);
    expect((await s.patient.get('/api/patients/me/orders?status=closed')).body.data.map((o) => o.status)).toEqual(['expired']);
  });

  it('only verified pharmacies with home delivery accept delivery orders, and orders need a verified email', async () => {
    const s = await scenario();
    const delivery = await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), items: [{ inventoryItemId: s.paraItem.id, quantity: 1 }], fulfilment: 'delivery', deliveryAddress: { line1: 'Ward 3, Thamel', district: 'Kathmandu' }, contactPhone: '9800000002' });
    expect(delivery.body.error.details[0].path).toBe('fulfilment');
    const unverified = await pharmacyWithStaff({ verified: false });
    expect((await s.patient.post('/api/patients/me/orders').send({ pharmacyId: String(unverified.org._id), items: [{ inventoryItemId: s.paraItem.id, quantity: 1 }], contactPhone: '9800000002' })).status).toBe(404);
    const unconfirmed = await login((await createUser({ roles: ['patient'], emailVerified: false })).email);
    expect((await unconfirmed.post('/api/patients/me/orders').send({ pharmacyId: String(s.org._id), items: [{ inventoryItemId: s.paraItem.id, quantity: 1 }], contactPhone: '9800000002' })).status).toBe(403);
    expect(await Prescription.countDocuments()).toBe(1);
  });
});
