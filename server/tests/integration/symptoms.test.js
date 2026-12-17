import { beforeEach, describe, expect, it } from 'vitest';
import { anon, createAdmin, createUser, getApp, login, resetDatabase } from '../helpers.js';

describe('Symptom assessment API', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('works without login and stores nothing for anonymous users', async () => {
    const http = await anon();
    const catalog = await http.get('/api/symptoms/catalog');
    expect(catalog.status).toBe(200);
    expect(catalog.body.data.redFlags.length).toBeGreaterThan(5);
    expect(catalog.body.data.clinicallyReviewed).toBe(false);

    const extract = await http.post('/api/symptoms/extract').send({ text: 'fever and cough, no vomiting' });
    expect(extract.body.data.symptoms.map((s) => s.id).sort()).toEqual(['cough', 'fever']);

    const res = await http.post('/api/symptoms/assess').send({ symptoms: ['cough'], ageYears: 30, durationDays: 2, save: true });
    expect(res.status).toBe(200);
    expect(res.body.data.level).toBe('self_care');
    expect(res.body.data.assessmentId).toBeNull();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('validates input', async () => {
    const http = await anon();
    expect((await http.post('/api/symptoms/assess').send({ ageYears: 30 })).status).toBe(400);
    expect((await http.post('/api/symptoms/assess').send({ symptoms: ['not_a_symptom'], ageYears: 30 })).status).toBe(400);
    expect((await http.post('/api/symptoms/assess').send({ symptoms: ['cough'] })).status).toBe(400);
    expect((await http.post('/api/symptoms/assess').send({ symptoms: ['cough'], ageYears: 30, sex: 'male', pregnant: true })).status).toBe(400);
  });

  it('saves history for patients who ask, privately', async () => {
    const patient = await createUser({ roles: ['patient'] });
    const s = await login(patient.email);
    const res = await s.post('/api/symptoms/assess').send({ symptoms: ['fever'], ageYears: 30, durationDays: 4, save: true });
    expect(res.body.data.level).toBe('urgent');
    const id = res.body.data.assessmentId;
    expect(id).toBeTruthy();

    const list = await s.get('/api/patients/me/assessments');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].result.level).toBe('urgent');

    const other = await login((await createUser({ roles: ['patient'] })).email);
    expect((await other.get(`/api/patients/me/assessments/${id}`)).status).toBe(404);
    expect((await s.delete(`/api/patients/me/assessments/${id}`)).status).toBe(204);
    expect((await s.get('/api/patients/me/assessments')).body.data).toHaveLength(0);
  });

  it('reports clinical review only after an approved review is recorded by an admin', async () => {
    const admin = await login((await createAdmin()).email);
    const rules = await admin.get('/api/admin/symptom-rules');
    expect(rules.body.data.rules.length).toBeGreaterThan(10);

    const patientSession = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patientSession.get('/api/admin/symptom-rules')).status).toBe(403);

    const review = await admin.post('/api/admin/symptom-rules/reviews').send({ outcome: 'approved', reviewerName: 'Dr. Reviewer', reviewerRegistration: 'NMC-1', reviewedAt: '2026-12-01' });
    expect(review.status).toBe(201);
    expect(review.body.data.clinicallyReviewed).toBe(true);
    const res = await (await anon()).post('/api/symptoms/assess').send({ symptoms: ['cough'], ageYears: 30, durationDays: 1 });
    expect(res.body.data.ruleSet.clinicallyReviewed).toBe(true);
  });
});
