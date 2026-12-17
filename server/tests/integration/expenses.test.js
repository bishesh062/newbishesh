import { beforeEach, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { PDF_BYTES, createDoctor, createOrganization, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { PharmacyOrder } from '../../src/modules/orders/pharmacyOrder.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { FileObject } from '../../src/modules/files/fileObject.model.js';

const today = () => DateTime.now().setZone('Asia/Kathmandu');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function patient(opts = {}) {
  const user = await createUser({ roles: ['patient'], ...opts });
  return { user, api: await login(user.email) };
}

const consultation = (over = {}) => ({ category: 'consultation', amount: 1500, date: today().startOf('month').toISODate(), description: 'OPD fee', providerName: 'Test Hospital (synthetic)', ...over });

describe('Expenses', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('records, edits and deletes a patient’s own expenses, with validation', async () => {
    const { api } = await patient();
    const created = await api.post('/api/expenses').send(consultation());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ category: 'consultation', categoryLabel: 'Doctor consultations', amount: 1500, currency: 'NPR', source: 'manual', description: 'OPD fee' });
    const id = created.body.data.id;

    const missing = await api.post('/api/expenses').send({});
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.map((d) => d.path).sort()).toEqual(['amount', 'category', 'date']);
    const future = await api.post('/api/expenses').send(consultation({ date: today().plus({ days: 2 }).toISODate() }));
    expect(future.body.error.details[0]).toMatchObject({ path: 'date', message: 'The date cannot be in the future' });
    expect((await api.post('/api/expenses').send(consultation({ amount: 0 }))).status).toBe(400);
    expect((await api.post('/api/expenses').send(consultation({ amount: 12.345 }))).status).toBe(400);

    // PUT replaces the record: the description left out is cleared.
    const edited = await api.put(`/api/expenses/${id}`).send({ category: 'laboratory', amount: 850.5, date: consultation().date });
    expect(edited.body.data).toMatchObject({ category: 'laboratory', amount: 850.5, description: null, providerName: null });

    // Other people cannot see or change it.
    const other = await patient();
    expect((await other.api.get(`/api/expenses/${id}`)).status).toBe(404);
    expect((await other.api.put(`/api/expenses/${id}`).send(consultation())).status).toBe(404);
    expect((await other.api.delete(`/api/expenses/${id}`)).status).toBe(404);
    expect((await other.api.get('/api/expenses')).body.data).toEqual([]);
    const doctor = await createDoctor();
    expect((await (await login(doctor.user.email)).get('/api/expenses')).body.error.code).toBe('ROLE_REQUIRED');

    expect((await api.delete(`/api/expenses/${id}`)).status).toBe(204);
    expect((await api.get(`/api/expenses/${id}`)).status).toBe(404);
  });

  it('needs a verified email to save, and links only to the patient’s own records', async () => {
    const unverified = await patient({ emailVerified: false });
    expect((await unverified.api.get('/api/expenses')).status).toBe(200);
    expect((await unverified.api.post('/api/expenses').send(consultation())).body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const { user, api } = await patient();
    const other = await patient();
    const doctor = await createDoctor({ name: 'Dr. Synthetic' });
    // Fixed, distinct past slots: one doctor cannot have two appointments at the same time.
    const appointment = (who, hoursAgo) =>
      Appointment.create({
        referenceCode: `APT-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
        patient: who._id,
        practitioner: doctor.user._id,
        practitionerProfile: doctor.profile._id,
        startAt: new Date(Date.now() - hoursAgo * 3_600_000),
        endAt: new Date(Date.now() - hoursAgo * 3_600_000 + 1_800_000),
        timezone: 'Asia/Kathmandu',
        mode: 'in_person',
        status: 'completed',
      });
    const mine = await appointment(user, 24);
    const theirs = await appointment(other.user, 48);

    const linked = await api.post('/api/expenses').send(consultation({ appointmentId: String(mine._id) }));
    expect(linked.body.data.appointment).toMatchObject({ id: String(mine._id), referenceCode: mine.referenceCode, doctorName: 'Dr. Synthetic' });
    const notMine = await api.post('/api/expenses').send(consultation({ appointmentId: String(theirs._id) }));
    expect(notMine.status).toBe(400);
    expect(notMine.body.error.details[0]).toMatchObject({ path: 'appointmentId' });
    // Leaving the link out on PUT removes it.
    const unlinked = await api.put(`/api/expenses/${linked.body.data.id}`).send(consultation());
    expect(unlinked.body.data.appointment).toBeNull();
  });

  it('adds a dispensed pharmacy order once, using the amount the pharmacy recorded', async () => {
    const { user, api } = await patient();
    const other = await patient();
    const { org } = await createOrganization({ type: 'pharmacy', name: 'Synthetic Pharmacy' });
    const dispensedAt = new Date('2026-12-01T20:30:00Z'); // 2 Dec in Nepal (UTC+5:45)
    const order = await PharmacyOrder.create({ referenceCode: 'ORD-TEST0001', patient: user._id, pharmacy: org._id, status: 'dispensed', dispensedAt, totalMinor: 42_000, amountPaidMinor: 40_000 });
    const open = await PharmacyOrder.create({ referenceCode: 'ORD-TEST0002', patient: user._id, pharmacy: org._id, status: 'ready', totalMinor: 10_000 });

    const added = await api.post('/api/expenses').send({ pharmacyOrderId: String(order._id) });
    expect(added.status).toBe(201);
    expect(added.body.data).toMatchObject({ source: 'pharmacy_order', category: 'medicines', amount: 400, pharmacyRecordedAmount: 400, date: '2026-12-02', providerName: 'Synthetic Pharmacy' });
    expect(added.body.data.pharmacyOrder).toMatchObject({ referenceCode: 'ORD-TEST0001', pharmacyName: 'Synthetic Pharmacy' });

    const again = await api.post('/api/expenses').send({ pharmacyOrderId: String(order._id) });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('EXPENSE_EXISTS_FOR_ORDER');
    expect((await api.post('/api/expenses').send({ pharmacyOrderId: String(open._id) })).body.error.code).toBe('INVALID_STATE');
    expect((await other.api.post('/api/expenses').send({ pharmacyOrderId: String(order._id) })).status).toBe(400);
    expect((await api.get(`/api/expenses?pharmacyOrder=${order._id}`)).body.data.map((e) => e.id)).toEqual([added.body.data.id]);

    // The patient can correct the amount; the pharmacy's figure is kept alongside.
    const corrected = await api.put(`/api/expenses/${added.body.data.id}`).send({ category: 'medicines', amount: 380, date: '2026-12-02' });
    expect(corrected.body.data).toMatchObject({ amount: 380, pharmacyRecordedAmount: 400, source: 'pharmacy_order' });
  });

  it('reports totals by month, year and category in NPR', async () => {
    const { api } = await patient();
    const t = today();
    const thisMonth = t.startOf('month').toISODate();
    const lastYear = t.minus({ years: 1 }).set({ month: 2, day: 10 }).toISODate();
    for (const body of [
      { category: 'medicines', amount: 250.25, date: thisMonth },
      { category: 'medicines', amount: 749.75, date: thisMonth },
      { category: 'consultation', amount: 1500, date: thisMonth },
      { category: 'admission', amount: 20000, date: t.startOf('year').toISODate() },
      { category: 'laboratory', amount: 1200, date: lastYear },
    ]) {
      expect((await api.post('/api/expenses').send(body)).status).toBe(201);
    }

    const r = (await api.get('/api/expenses/reports')).body.data;
    expect(r.year).toBe(t.year);
    expect(r.totals).toMatchObject({ allTime: 23700, allTimeCount: 5, year: 22500, yearCount: 4, thisYear: 22500 });
    expect(r.totals.thisMonth).toBe(t.month === 1 ? 22500 : 2500);
    expect(r.monthly).toHaveLength(12);
    expect(r.monthly[t.month - 1]).toMatchObject({ month: t.toFormat('yyyy-MM') });
    expect(r.monthly.reduce((s, m) => s + m.total, 0)).toBe(22500);
    expect(r.byCategory.slice(0, 3).map((c) => [c.category, c.total])).toEqual([['admission', 20000], ['consultation', 1500], ['medicines', 1000]]);
    expect(r.groups).toEqual({ medicines: 1000, consultations: 1500, hospital: 20000 });
    expect(r.years.map((y) => [y.year, y.total])).toEqual([[t.year, 22500], [t.year - 1, 1200]]);
    expect((await api.get(`/api/expenses/reports?year=${t.year - 1}`)).body.data.totals.year).toBe(1200);

    const list = await api.get(`/api/expenses?category=medicines&from=${thisMonth}`);
    expect(list.body.meta).toMatchObject({ total: 2, totalAmount: 1000, currency: 'NPR' });
  });

  it('tracks budgets and sends one discreet in-app alert when one is passed', async () => {
    const { user, api } = await patient();
    const dup = await api.put('/api/expenses/budgets').send({ budgets: [{ period: 'monthly', limit: 1000 }, { period: 'monthly', limit: 2000 }] });
    expect(dup.status).toBe(400);
    const set = await api.put('/api/expenses/budgets').send({ budgets: [{ category: null, period: 'monthly', limit: 2000 }, { category: 'medicines', period: 'monthly', limit: 500 }] });
    expect(set.body.data.map((b) => [b.categoryLabel, b.limit, b.spent, b.status])).toEqual([['All healthcare spending', 2000, 0, 'ok'], ['Medicines', 500, 0, 'ok']]);

    const day = today().toISODate();
    await api.post('/api/expenses').send({ category: 'medicines', amount: 600, date: day });
    await api.post('/api/expenses').send({ category: 'consultation', amount: 1100, date: day });
    const budgets = (await api.get('/api/expenses/budgets')).body.data;
    expect(budgets.map((b) => [b.category, b.spent, b.percent, b.status])).toEqual([[null, 1700, 85, 'near'], ['medicines', 600, 120, 'over']]);

    await api.post('/api/expenses').send({ category: 'medicines', amount: 50, date: day }); // still over: no second alert
    const alerts = await Notification.find({ recipient: user._id, category: 'expense' }).lean();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ sensitive: true, link: '/patient/expenses' });
    expect(`${alerts[0].title} ${alerts[0].body}`).not.toMatch(/600|Medicine/i);
    expect(alerts[0].delivery.email.status).toBe('not_requested'); // in-app only, never emailed
  });

  it('exports CSV (safe in spreadsheets) and PDF, and keeps receipts private', async () => {
    const { user, api } = await patient({ name: 'Synthetic Patient' });
    const day = today().startOf('month').toISODate();
    const formula = await api.post('/api/expenses').send({ category: 'other', amount: 99, date: day, description: '=HYPERLINK("http://example.test")' });
    await api.post('/api/expenses').send({ category: 'medicines', amount: 120.5, date: day, description: 'औषधि, "syrup"' });

    const csv = await api.get('/api/expenses/export?format=csv');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="healthcare-expenses-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.text.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('Date,Category,Amount (NPR),Description,Provider,Linked records,Source of amount,Receipt attached');
    expect(lines).toHaveLength(3);
    expect(csv.text).toContain(`"'=HYPERLINK(""http://example.test"")"`);
    expect(csv.text).toContain('"औषधि, ""syrup"""');
    expect(csv.text).toContain(',120.50,');

    const pdf = await api.get('/api/expenses/export?format=pdf').buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await api.get('/api/expenses/export?format=xls')).status).toBe(400);

    // Receipts: only images or PDFs, visible to the owner only, removed with the expense.
    const id = formula.body.data.id;
    expect((await api.post(`/api/expenses/${id}/receipt`).attach('file', Buffer.from('not a receipt'), 'r.txt')).status).toBe(400);
    const withReceipt = await api.post(`/api/expenses/${id}/receipt`).attach('file', PNG, 'receipt.png');
    expect(withReceipt.status).toBe(201);
    const receipt = withReceipt.body.data.receipt;
    expect(receipt).toMatchObject({ mimeType: 'image/png', originalName: 'receipt.png' });
    expect((await api.get(receipt.url)).status).toBe(200);
    const other = await patient();
    expect((await other.api.get(receipt.url)).status).toBe(403);
    const replaced = await api.post(`/api/expenses/${id}/receipt`).attach('file', PDF_BYTES, 'receipt.pdf');
    expect(replaced.body.data.receipt.mimeType).toBe('application/pdf');
    expect((await FileObject.findById(receipt.id).lean()).deletedAt).toBeTruthy(); // the old one is gone
    expect((await api.delete(`/api/expenses/${id}`)).status).toBe(204);
    expect((await FileObject.findById(replaced.body.data.receipt.id).lean()).deletedAt).toBeTruthy();
    expect(user.name).toBe('Synthetic Patient');
  });
});
