import { beforeEach, describe, expect, it } from 'vitest';
import { PDF_BYTES, createDoctor, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { Prescription } from '../../src/modules/prescriptions/prescription.model.js';
import { Consent } from '../../src/modules/consents/consent.model.js';

/** An appointment happening now, created directly so clinical actions are allowed. */
async function currentAppointment(patient, doctor, status = 'confirmed') {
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
    status,
  });
}

const rxBody = (overrides = {}) => ({
  items: [{ name: 'Cetirizine', strength: '10 mg', form: 'tablet', dose: '1 tablet', frequency: 'once daily at night', durationDays: 5 }],
  notes: 'Return if not better in a week.',
  attest: true,
  ...overrides,
});

describe('Consent-based access to health information', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('doctors see records only while the patient shares them, and every access is logged', async () => {
    const patient = await createUser({ roles: ['patient'], name: 'Gita Patient' });
    const p = await login(patient.email);
    const doctor = await createDoctor({ name: 'Dr. Ram' });
    const d = await login(doctor.user.email);

    const upload = await p.post('/api/patients/me/records').field('title', 'Blood test').field('recordType', 'lab_report').field('recordDate', '2026-11-30').attach('file', PDF_BYTES, 'cbc.pdf');
    expect(upload.status).toBe(201);
    const fileUrl = upload.body.data.file.url;
    expect((await p.get('/api/patients/me/records')).body.data).toHaveLength(1);

    // No consent yet.
    expect((await d.get(`/api/doctors/me/patients/${patient._id}/records`)).body.error.code).toBe('CONSENT_REQUIRED');
    expect((await d.get(fileUrl.replace('/api', '/api'))).status).toBe(403);

    // Patient shares records.
    const grant = await p.post('/api/patients/me/consents').send({ practitionerProfileId: String(doctor.profile._id), scopes: ['records'], expiresInDays: 7 });
    expect(grant.status).toBe(201);
    expect(grant.body.data).toMatchObject({ status: 'active', scopes: ['records'] });
    const records = await d.get(`/api/doctors/me/patients/${patient._id}/records`);
    expect(records.status).toBe(200);
    expect(records.body.data[0].title).toBe('Blood test');
    const download = await d.get(fileUrl);
    expect(download.status).toBe(200);
    expect(download.headers['cache-control']).toBe('private, no-store');
    // Only "records" were shared — not prescriptions.
    expect((await d.get(`/api/doctors/me/patients/${patient._id}/prescriptions`)).body.error.code).toBe('CONSENT_REQUIRED');

    const patients = await d.get('/api/doctors/me/patients');
    expect(patients.body.data).toEqual([expect.objectContaining({ id: String(patient._id), name: 'Gita Patient', sharedScopes: ['records'] })]);

    // The patient can see who looked.
    const log = await p.get('/api/patients/me/access-log');
    const actions = log.body.data.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['patient.records.list', 'record.file.view']));
    expect(log.body.data[0].actor.name).toBe('Dr. Ram');
    expect(log.body.data[0]).not.toHaveProperty('ip');

    // Revoking ends access immediately.
    expect((await p.delete(`/api/patients/me/consents/${grant.body.data.id}`)).status).toBe(204);
    expect((await d.get(`/api/doctors/me/patients/${patient._id}/records`)).status).toBe(403);
    expect((await d.get(fileUrl)).status).toBe(403);

    // Expired consent does not count.
    await p.post('/api/patients/me/consents').send({ practitionerProfileId: String(doctor.profile._id), scopes: ['records'] });
    await Consent.updateOne({ patient: patient._id, status: 'active' }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await d.get(`/api/doctors/me/patients/${patient._id}/records`)).status).toBe(403);
  });

  it('validates record uploads and lets patients edit and delete them', async () => {
    const p = await login((await createUser({ roles: ['patient'] })).email);
    expect((await p.post('/api/patients/me/records').field('title', 'X').attach('file', Buffer.from('not a pdf'), 'x.pdf')).status).toBe(400);
    expect((await p.post('/api/patients/me/records').attach('file', PDF_BYTES, 'x.pdf')).status).toBe(400); // no title
    const up = await p.post('/api/patients/me/records').field('title', 'X-ray').field('recordType', '').attach('file', PDF_BYTES, 'xray.pdf');
    expect(up.status).toBe(201);
    expect(up.body.data.recordType).toBe('other');
    const patch = await p.patch(`/api/patients/me/records/${up.body.data.id}`).send({ title: 'Chest X-ray', recordType: 'imaging' });
    expect(patch.body.data).toMatchObject({ title: 'Chest X-ray', recordType: 'imaging' });
    const other = await login((await createUser({ roles: ['patient'] })).email);
    expect((await other.delete(`/api/patients/me/records/${up.body.data.id}`)).status).toBe(404);
    expect((await other.get(up.body.data.file.url)).status).toBe(403);
    expect((await p.delete(`/api/patients/me/records/${up.body.data.id}`)).status).toBe(204);
    expect((await p.get(up.body.data.file.url)).status).toBe(404);
  });

  it('booking can share health information with the doctor for a limited time', async () => {
    const doctor = await createDoctor();
    const d = await login(doctor.user.email);
    await d.put('/api/doctors/me/availability').send({ availability: Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i, startTime: '06:00', endTime: '22:00', slotMinutes: 30 })) });
    const patient = await createUser({ roles: ['patient'] });
    const p = await login(patient.email);
    const [slot] = (await p.get(`/api/doctors/${doctor.profile._id}/slots`)).body.data;
    const book = await p.post('/api/appointments').send({ practitionerProfileId: String(doctor.profile._id), startAt: slot.startAt, mode: 'in_person', shareHealthInformation: true });
    expect(book.body.data.sharedHealthInformation).toBe(true);
    const consents = (await p.get('/api/patients/me/consents')).body.data;
    expect(consents[0].scopes).toEqual(expect.arrayContaining(['profile', 'records', 'prescriptions']));
    expect(new Date(consents[0].expiresAt).getTime()).toBeGreaterThan(new Date(slot.endAt).getTime());
    const summary = await d.get(`/api/doctors/me/patients/${patient._id}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.profile).not.toBeNull();
  });
});

describe('Consultation notes', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('drafts are private to the doctor; finalised notes are shared and amendments keep history', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const doctor = await createDoctor();
    const appt = await currentAppointment(patient, doctor);
    const d = await login(doctor.user.email);
    const p = await login(patient.email);
    const url = `/api/appointments/${appt._id}/consultation`;

    const save = await d.put(url).send({ chiefComplaint: 'Cough', vitals: { temperatureC: 37.8, spo2: 98 }, plan: 'Rest and fluids', followUpDate: '' });
    expect(save.status).toBe(200);
    expect((await p.get(url)).body.data).toBeNull();
    expect((await p.put(url).send({ plan: 'x' })).status).toBe(403);

    const fin = await d.post(`${url}/finalize`);
    expect(fin.body.data.status).toBe('finalized');
    expect((await Appointment.findById(appt._id)).status).toBe('completed');
    expect((await p.get(url)).body.data.plan).toBe('Rest and fluids');

    expect((await d.put(url).send({ plan: 'Changed' })).body.error.code).toBe('VALIDATION_ERROR');
    const amend = await d.put(url).send({ plan: 'Rest, fluids and review in 3 days', amendmentReason: 'Added review advice' });
    expect(amend.body.data.amendments).toHaveLength(1);
    expect((await p.get('/api/patients/me/consultations')).body.data).toHaveLength(1);
  });

  it('cannot be written before the appointment or for unconfirmed ones', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const doctor = await createDoctor();
    const d = await login(doctor.user.email);
    const pending = await currentAppointment(patient, doctor, 'pending');
    expect((await d.put(`/api/appointments/${pending._id}/consultation`).send({ plan: 'x' })).status).toBe(409);
    const future = await currentAppointment(patient, doctor);
    await Appointment.updateOne({ _id: future._id }, { startAt: new Date(Date.now() + 5 * 3600_000), endAt: new Date(Date.now() + 6 * 3600_000) });
    expect((await d.put(`/api/appointments/${future._id}/consultation`).send({ plan: 'x' })).status).toBe(409);
  });
});

describe('Prescriptions', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('requires a verified doctor, a real appointment and an attestation', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const doctor = await createDoctor();
    const appt = await currentAppointment(patient, doctor);
    const d = await login(doctor.user.email);
    expect((await d.post(`/api/appointments/${appt._id}/prescriptions`).send(rxBody({ attest: false }))).status).toBe(400);
    expect((await d.post(`/api/appointments/${appt._id}/prescriptions`).send(rxBody({ items: [{ name: 'X', dose: '1', frequency: 'daily' }] }))).status).toBe(400); // no duration

    const unverified = await createDoctor({ verified: false });
    const appt2 = await currentAppointment(patient, unverified);
    const u = await login(unverified.user.email);
    expect((await u.post(`/api/appointments/${appt2._id}/prescriptions`).send(rxBody())).body.error.code).toBe('DOCTOR_NOT_VERIFIED');

    const other = await login((await createDoctor()).user.email);
    expect((await other.post(`/api/appointments/${appt._id}/prescriptions`).send(rxBody())).status).toBe(404);
    const p = await login(patient.email);
    expect((await p.post(`/api/appointments/${appt._id}/prescriptions`).send(rxBody())).status).toBe(403);
  });

  it('issues, amends with version history, revokes, detects tampering and renders a PDF', async () => {
    const patient = await createUser({ roles: ['patient'], name: 'Hari Patient' });
    const doctor = await createDoctor({ name: 'Dr. Sita' });
    const appt = await currentAppointment(patient, doctor);
    const d = await login(doctor.user.email);
    const p = await login(patient.email);

    const created = await d.post(`/api/appointments/${appt._id}/prescriptions`).send(rxBody());
    expect(created.status).toBe(201);
    const v1 = created.body.data;
    expect(v1).toMatchObject({ version: 1, status: 'active', integrityOk: true, patient: { name: 'Hari Patient' } });
    expect(v1.referenceCode).toMatch(/^RX-/);
    expect(v1.attestation.statement).toContain('Dr. Sita');
    expect(v1.attestation.contentHash).toMatch(/^[a-f0-9]{64}$/);

    expect((await p.get('/api/patients/me/prescriptions')).body.data).toHaveLength(1);

    const amended = await d.post(`/api/prescriptions/${v1.id}/amend`).send(rxBody({ reason: 'Longer course', items: [{ name: 'Cetirizine', strength: '10 mg', dose: '1 tablet', frequency: 'once daily', durationDays: 10 }] }));
    expect(amended.status).toBe(201);
    expect(amended.body.data).toMatchObject({ version: 2, referenceCode: v1.referenceCode, previousVersionId: v1.id, amendReason: 'Longer course' });
    expect((await d.post(`/api/prescriptions/${v1.id}/amend`).send(rxBody({ reason: 'again' }))).status).toBe(409);
    const versions = await p.get(`/api/prescriptions/${amended.body.data.id}/versions`);
    expect(versions.body.data.map((x) => [x.version, x.status])).toEqual([[2, 'active'], [1, 'superseded']]);
    expect((await p.get('/api/patients/me/prescriptions')).body.data.map((x) => x.version)).toEqual([2]);

    const pdf = await p.get(`/api/prescriptions/${amended.body.data.id}/pdf`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');

    // Changing stored data behind the API's back is detected.
    await Prescription.updateOne({ _id: amended.body.data.id }, { $set: { 'items.0.dose': '2 tablets' } });
    expect((await p.get(`/api/prescriptions/${amended.body.data.id}`)).body.data.integrityOk).toBe(false);

    const revoke = await d.post(`/api/prescriptions/${amended.body.data.id}/revoke`).send({ reason: 'Entered for the wrong patient' });
    expect(revoke.body.data.status).toBe('revoked');
    expect((await p.get('/api/patients/me/prescriptions')).body.data).toHaveLength(0);
    expect((await p.get('/api/patients/me/prescriptions?status=all')).body.data).toHaveLength(1);
  });

  it('warns about recorded allergies and requires acknowledgement', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const p = await login(patient.email);
    await p.put('/api/patients/me/allergies').send([{ substance: 'Amoxicillin', reaction: 'Hives', severity: 'moderate' }]);
    const doctor = await createDoctor();
    const appt = await currentAppointment(patient, doctor);
    const d = await login(doctor.user.email);
    const body = rxBody({ items: [{ name: 'Amoxicillin', strength: '500 mg', dose: '1 capsule', frequency: 'three times daily', durationDays: 5 }] });
    const warn = await d.post(`/api/appointments/${appt._id}/prescriptions`).send(body);
    expect(warn.status).toBe(409);
    expect(warn.body.error.code).toBe('PRESCRIPTION_WARNINGS');
    expect(warn.body.error.details[0].code).toBe('ALLERGY_MATCH');
    const ok = await d.post(`/api/appointments/${appt._id}/prescriptions`).send({ ...body, acknowledgeWarnings: true });
    expect(ok.status).toBe(201);
    expect(ok.body.data.acknowledgedWarnings[0].code).toBe('ALLERGY_MATCH');
  });

  it('other doctors can read a prescription only with consent, and that read is audited', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const doctor = await createDoctor();
    const appt = await currentAppointment(patient, doctor);
    const rx = (await (await login(doctor.user.email)).post(`/api/appointments/${appt._id}/prescriptions`).send(rxBody())).body.data;
    const second = await createDoctor({ name: 'Dr. Second' });
    const s = await login(second.user.email);
    expect((await s.get(`/api/prescriptions/${rx.id}`)).status).toBe(404);
    const p = await login(patient.email);
    await p.post('/api/patients/me/consents').send({ practitionerProfileId: String(second.profile._id), scopes: ['prescriptions'] });
    const read = await s.get(`/api/prescriptions/${rx.id}`);
    expect(read.status).toBe(200);
    expect(read.body.data.viewerRole).toBe('consent');
    const log = (await p.get('/api/patients/me/access-log')).body.data;
    expect(log.some((e) => e.action === 'prescription.view' && e.actor.name === 'Dr. Second')).toBe(true);
  });
});
