/**
 * "Download my data": everything the platform holds about the signed-in person as a patient and
 * account holder, as one JSON document. It contains only what that person can already see in the
 * app (for example finalised visit notes, not drafts), and never secrets: password and token
 * hashes, file storage keys and internal flags are left out.
 *
 * Uploaded files themselves are not embedded; their names and ids are listed, and each can be
 * downloaded from the app.
 *
 * Doctors and organisation staff get their own account, profile and memberships, but not their
 * patients' data: that belongs to the patients and to the organisation's records.
 */
import mongoose from 'mongoose';
import { env } from '../../config/env.js';

/** Fields never exported, wherever they appear. */
const DROP = new Set([
  '__v',
  'passwordHash',
  'failedLoginAttempts',
  'lockUntil',
  'refreshTokenHash',
  'previousTokenHash',
  'storageKey',
  'isSeedData',
  'slotHeld',
  'dispensingStartedAt',
  'previous', // earlier text of amended notes: the app shows when and why, not the old text
  'keys', // push subscription encryption keys
]);

function clean(value) {
  if (value instanceof mongoose.Types.ObjectId) return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !DROP.has(key))
        .map(([key, v]) => [key === '_id' ? 'id' : key, clean(v)]),
    );
  }
  return value;
}

const model = (name) => mongoose.model(name);
const find = (name, filter, sort = { createdAt: 1 }) => model(name).find(filter).sort(sort).lean();

export async function exportPersonalData(userId) {
  const id = new mongoose.Types.ObjectId(String(userId));
  const [
    user,
    patientProfile,
    practitionerProfile,
    memberships,
    appointments,
    consultations,
    prescriptions,
    records,
    consents,
    expenses,
    budgets,
    schedules,
    doses,
    orders,
    assessments,
    notifications,
    sessions,
    files,
  ] = await Promise.all([
    model('User').findById(id).lean(),
    model('PatientProfile').findOne({ user: id }).lean(),
    model('PractitionerProfile').findOne({ user: id }).lean(),
    find('Membership', { user: id }),
    find('Appointment', { patient: id }, { startAt: 1 }),
    find('Consultation', { patient: id, status: 'finalized' }),
    find('Prescription', { patient: id }, { issuedAt: 1 }),
    find('MedicalRecord', { patient: id, deletedAt: null }),
    find('Consent', { patient: id }),
    find('Expense', { patient: id }, { date: 1 }),
    find('ExpenseBudget', { patient: id }),
    find('MedicationSchedule', { patient: id }),
    find('MedicationDose', { patient: id }, { at: 1 }),
    find('PharmacyOrder', { patient: id }),
    find('SymptomAssessment', { user: id }),
    find('Notification', { recipient: id }),
    find('Session', { user: id }),
    find('FileObject', { owner: id, deletedAt: null }),
  ]);

  return clean({
    about: {
      generatedAt: new Date(),
      service: env.APP_NAME,
      contents:
        'Everything this service holds about you as a patient and account holder. Amounts in fields ending in "Minor" are in paisa (100 paisa = 1 rupee). Uploaded files are listed under "files" and can be downloaded from the app.',
    },
    account: user,
    patientProfile,
    doctorProfile: practitionerProfile,
    organisationMemberships: memberships,
    appointments,
    visitNotes: consultations,
    prescriptions,
    medicalRecords: records,
    consents,
    expenses,
    expenseBudgets: budgets,
    medicationReminders: schedules,
    medicationDoses: doses,
    pharmacyOrders: orders,
    symptomChecks: assessments,
    notifications,
    signInSessions: sessions,
    files,
  });
}
