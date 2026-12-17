/**
 * Performance guard: the queries that run constantly (background tasks every 30 s to 10 min) or
 * on busy pages must be answered from an index, never by reading the whole collection. MongoDB's
 * query planner is asked how it would run each one (explain); a COLLSCAN anywhere in the winning
 * plan fails the test. The shapes below mirror the real queries in the services.
 */
import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { getApp } from '../helpers.js';
import { MedicationDose, MedicationSchedule } from '../../src/modules/medications/medication.model.js';
import { Appointment } from '../../src/modules/appointments/appointment.model.js';
import { PharmacyOrder } from '../../src/modules/orders/pharmacyOrder.model.js';
import { Job } from '../../src/modules/jobs/job.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { AuditLog } from '../../src/modules/audit/auditLog.model.js';
import { Consent } from '../../src/modules/consents/consent.model.js';
import { Prescription } from '../../src/modules/prescriptions/prescription.model.js';
import { Expense } from '../../src/modules/expenses/expense.model.js';

/** Every stage name in the winning plan (classic and slot-based engine formats). */
function stages(explain) {
  const doc = Array.isArray(explain) ? explain[0] : explain;
  const planner = doc.queryPlanner ?? doc.stages?.[0]?.$cursor?.queryPlanner;
  const found = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.stage === 'string') found.push(node.stage);
    for (const value of Object.values(node)) walk(value);
  };
  walk(planner.winningPlan);
  return found;
}

const id = () => new mongoose.Types.ObjectId();

describe('Query plans for frequent queries', () => {
  beforeAll(async () => {
    await getApp(); // builds every model's indexes
  });

  const now = new Date();
  const cases = {
    'medication reminders due (every 30 s)': () => MedicationSchedule.find({ status: 'active', mode: 'scheduled', nextDoseAt: { $ne: null, $lte: now } }).sort({ nextDoseAt: 1 }).limit(200),
    '"when needed" medicines that ended (every 30 s)': () => MedicationSchedule.find({ mode: 'as_needed', status: 'active', endDate: { $ne: null, $lt: now } }),
    'missed doses (every minute)': () => MedicationDose.find({ status: 'due', missAt: { $lte: now } }).sort({ missAt: 1 }).limit(500),
    'unconfirmed appointments to expire (every 5 min)': () => Appointment.find({ status: 'pending', startAt: { $lte: now } }).limit(200),
    'stale pharmacy orders (every 10 min)': () => PharmacyOrder.find({ $or: [{ status: 'quoted', quoteExpiresAt: { $lte: now } }, { status: 'requested', createdAt: { $lte: now } }] }).limit(200),
    'next job for a worker (every poll)': () => Job.find({ status: 'queued', runAt: { $lte: now } }).sort({ runAt: 1 }).limit(1),
    "a doctor's appointment list": () => Appointment.find({ practitioner: id() }).sort({ startAt: 1 }).limit(20),
    "a doctor's appointments in a date range": () => Appointment.find({ practitioner: id(), startAt: { $gte: now, $lte: now } }).sort({ startAt: 1 }).limit(20),
    "a doctor's patient list": () => Appointment.aggregate([{ $match: { practitioner: id() } }, { $group: { _id: '$patient', last: { $max: '$startAt' } } }]),
    'notifications list': () => Notification.find({ recipient: id() }).sort({ createdAt: -1 }).limit(20),
    'unread notification count': () => Notification.find({ recipient: id(), readAt: null }),
    'admin audit log, newest first': () => AuditLog.find({}).sort({ createdAt: -1 }).limit(50),
    'admin audit log filtered by action': () => AuditLog.find({ action: /^admin\./ }).sort({ createdAt: -1 }).limit(50),
    "patient's access log": () => AuditLog.find({ subjectPatient: id() }).sort({ createdAt: -1 }).limit(50),
    'active consent check (every doctor read)': () => Consent.find({ patient: id(), grantee: id(), status: 'active', expiresAt: { $gt: now } }).limit(1),
    "patient's prescriptions": () => Prescription.find({ patient: id() }).sort({ issuedAt: -1 }).limit(20),
    "patient's expenses": () => Expense.find({ patient: id() }).sort({ date: -1, createdAt: -1 }).limit(20),
  };

  for (const [name, query] of Object.entries(cases)) {
    it(`uses an index: ${name}`, async () => {
      const plan = stages(await query().explain('queryPlanner'));
      expect(plan, `${name}: ${plan.join(' > ')}`).not.toContain('COLLSCAN');
      expect(plan.some((s) => ['IXSCAN', 'EXPRESS_IXSCAN', 'IDHACK', 'COUNT_SCAN', 'DISTINCT_SCAN'].includes(s)), `${name}: ${plan.join(' > ')}`).toBe(true);
    });
  }
});
