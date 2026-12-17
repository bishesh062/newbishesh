import { beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { DateTime } from 'luxon';
import { createUser, getApp, login, resetDatabase } from '../helpers.js';
import { AuditLog } from '../../src/modules/audit/auditLog.model.js';

const today = () => DateTime.now().setZone('Asia/Kathmandu').toISODate();
const expense = (description) => ({ category: 'consultation', amount: 1500, date: today(), description });

async function patient() {
  const user = await createUser({ roles: ['patient'] });
  return { user, api: await login(user.email) };
}

describe('Download my data (GET /api/me/export)', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('returns the person’s own records as a file, without secrets, drafts or other people’s data', async () => {
    const me = await patient();
    const other = await patient();
    await me.api.post('/api/expenses').send(expense('Synthetic OPD fee')).expect(201);
    await other.api.post('/api/expenses').send(expense('Someone else’s fee')).expect(201);

    // Visit notes: the patient sees finalised notes only, so the export must not contain drafts.
    const base = { patient: me.user._id, practitioner: new mongoose.Types.ObjectId(), appointment: new mongoose.Types.ObjectId(), createdAt: new Date() };
    await mongoose.connection.collection('consultations').insertMany([
      { ...base, status: 'finalized', assessment: 'Synthetic final note', amendments: [{ at: new Date(), reason: 'typo', previous: { assessment: 'old text' } }] },
      { ...base, appointment: new mongoose.Types.ObjectId(), status: 'draft', assessment: 'Synthetic draft note' },
    ]);
    // A deleted record stays out.
    await mongoose.connection.collection('medicalrecords').insertOne({ patient: me.user._id, title: 'Deleted synthetic record', deletedAt: new Date(), createdAt: new Date() });

    const res = await me.api.get('/api/me/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="my-health-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers['cache-control']).toBe('no-store');

    const data = res.body;
    expect(data.account).toMatchObject({ id: String(me.user._id), email: me.user.email });
    expect(data.expenses.map((e) => e.description)).toEqual(['Synthetic OPD fee']);
    expect(data.visitNotes.map((c) => c.assessment)).toEqual(['Synthetic final note']);
    expect(data.visitNotes[0].amendments[0]).toEqual({ at: expect.any(String), reason: 'typo' });
    expect(data.medicalRecords).toEqual([]);
    expect(data.signInSessions.length).toBeGreaterThan(0);
    expect(data.about.contents).toMatch(/paisa/);

    const text = JSON.stringify(data);
    for (const secret of ['passwordHash', 'refreshTokenHash', 'previousTokenHash', 'storageKey', 'failedLoginAttempts', 'Someone else', 'Synthetic draft note', 'old text']) {
      expect(text).not.toContain(secret);
    }

    const audit = await AuditLog.findOne({ action: 'user.data_export' }).lean();
    expect(String(audit.actor)).toBe(String(me.user._id));
  });

  it('requires sign-in', async () => {
    expect((await request(await getApp()).get('/api/me/export')).status).toBe(401);
  });
});
