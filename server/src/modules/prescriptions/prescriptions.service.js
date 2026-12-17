import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Prescription } from './prescription.model.js';
import { Appointment } from '../appointments/appointment.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { PatientProfile } from '../patients/patientProfile.model.js';
import { User } from '../users/user.model.js';
import { hasConsent } from '../consents/consents.service.js';
import { notify } from '../notifications/notifications.service.js';
import { EVENTS, emitEventAndWait } from '../../common/events.js';
import { errors } from '../../common/errors.js';
import { logger } from '../../config/logger.js';
import { VERIFICATION_STATUS } from '../../common/permissions.js';
import { referenceCode } from '../../common/utils/crypto.js';
import { paginate } from '../../common/utils/pagination.js';

const EARLY_START_MS = 30 * 60_000;

/** Deterministic JSON (sorted keys) so the same content always gives the same hash. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value && typeof value === 'object' && !(value instanceof mongoose.Types.ObjectId)) {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined && value[k] !== null)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value instanceof mongoose.Types.ObjectId ? String(value) : value);
}

function normalizeItems(items) {
  return items.map((i) => ({
    name: i.name,
    strength: i.strength,
    form: i.form,
    dose: i.dose,
    route: i.route,
    frequency: i.frequency,
    durationDays: i.durationDays,
    asNeeded: Boolean(i.asNeeded),
    quantity: i.quantity,
    instructions: i.instructions,
  }));
}

export function contentHashOf(p) {
  return crypto
    .createHash('sha256')
    .update(
      canonical({
        referenceCode: p.referenceCode,
        version: p.version,
        previousVersion: p.previousVersion,
        patient: p.patient,
        practitioner: p.practitioner,
        licenseNumber: p.attestation?.licenseNumber ?? p.licenseNumber,
        appointment: p.appointment,
        items: normalizeItems(p.items),
        notes: p.notes,
        issuedAt: p.issuedAt,
        validUntil: p.validUntil,
      }),
    )
    .digest('hex');
}

/** True when the stored content still matches the hash recorded at signing. */
export function verifyIntegrity(p) {
  return contentHashOf(p) === p.attestation?.contentHash;
}

// ----- Safety checks -----

const words = (s) => String(s ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);

/**
 * Name-based checks only: an item whose name matches a recorded allergy, a medicine the patient
 * already lists as current, or a duplicate within the prescription. This is a prompt for the
 * doctor, not a clinical interaction check.
 */
export async function safetyWarnings(patientId, items) {
  const profile = await PatientProfile.findOne({ user: patientId }).select('allergies currentMedications').lean();
  const warnings = [];
  const seen = new Map();
  for (const item of items) {
    const itemWords = new Set(words(item.name));
    for (const allergy of profile?.allergies ?? []) {
      if (words(allergy.substance).some((w) => itemWords.has(w))) {
        warnings.push({ code: 'ALLERGY_MATCH', message: `"${item.name}" matches the patient's recorded allergy to "${allergy.substance}"${allergy.reaction ? ` (${allergy.reaction})` : ''}.` });
      }
    }
    for (const med of profile?.currentMedications ?? []) {
      if (words(med.name).some((w) => itemWords.has(w))) {
        warnings.push({ code: 'CURRENT_MEDICINE', message: `The patient already lists "${med.name}" as a current medicine.` });
      }
    }
    const key = item.name.trim().toLowerCase();
    if (seen.has(key)) warnings.push({ code: 'DUPLICATE_ITEM', message: `"${item.name}" appears more than once.` });
    seen.set(key, true);
  }
  return warnings;
}

// ----- Serialisation -----

export function serializePrescription(p, { patientUser, profile, organization } = {}) {
  return {
    id: String(p._id),
    referenceCode: p.referenceCode,
    version: p.version,
    chainId: String(p.chainId),
    previousVersionId: p.previousVersion ? String(p.previousVersion) : null,
    status: p.status === 'active' && p.validUntil < new Date() ? 'expired' : p.status,
    items: normalizeItems(p.items),
    notes: p.notes ?? null,
    issuedAt: p.issuedAt,
    validUntil: p.validUntil,
    amendReason: p.amendReason ?? null,
    acknowledgedWarnings: (p.acknowledgedWarnings ?? []).map(({ code, message }) => ({ code, message })),
    revokedAt: p.revokedAt ?? null,
    revokedReason: p.revokedReason ?? null,
    appointmentId: String(p.appointment),
    patient: patientUser ? { id: String(patientUser._id), name: patientUser.name } : { id: String(p.patient) },
    doctor: profile
      ? { profileId: String(profile._id), displayName: profile.displayName, title: profile.title ?? null, specialization: profile.specialization, licenseCouncil: p.attestation.licenseCouncil, licenseNumber: p.attestation.licenseNumber }
      : { profileId: String(p.practitionerProfile), displayName: p.attestation.practitionerName, licenseNumber: p.attestation.licenseNumber },
    organization: organization ? { id: String(organization._id), name: organization.name } : null,
    attestation: { statement: p.attestation.statement, attestedAt: p.attestation.attestedAt, contentHash: p.attestation.contentHash },
    integrityOk: verifyIntegrity(p),
    isDemoData: Boolean(p.isSeedData),
  };
}

async function hydrate(list) {
  const docs = Array.isArray(list) ? list : [list];
  const [users, profiles, orgs] = await Promise.all([
    User.find({ _id: { $in: docs.map((d) => d.patient) } }).select('name').lean(),
    PractitionerProfile.find({ _id: { $in: docs.map((d) => d.practitionerProfile) } }).select('displayName title specialization').lean(),
    mongoose.model('Organization').find({ _id: { $in: docs.map((d) => d.organization).filter(Boolean) } }).select('name').lean(),
  ]);
  const byId = (arr) => new Map(arr.map((x) => [String(x._id), x]));
  const u = byId(users);
  const pr = byId(profiles);
  const o = byId(orgs);
  const out = docs.map((d) => serializePrescription(d, { patientUser: u.get(String(d.patient)), profile: pr.get(String(d.practitionerProfile)), organization: d.organization ? o.get(String(d.organization)) : null }));
  return Array.isArray(list) ? out : out[0];
}

/** Serialises prescriptions with patient, doctor and organisation names (used by pharmacy orders). */
export const hydratePrescriptions = (list) => hydrate(list);

// ----- Writing -----

async function prescriberContext(doctorId) {
  const profile = await PractitionerProfile.findOne({ user: doctorId }).lean();
  if (!profile || profile.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw errors.forbidden('Only verified doctors can write prescriptions.', 'DOCTOR_NOT_VERIFIED');
  }
  return profile;
}

function attestationFor(profile, doc) {
  const name = `${profile.title ? `${profile.title} ` : ''}${profile.displayName}`;
  return {
    statement: `I, ${name} (${profile.licenseCouncil} registration ${profile.licenseNumber}), confirm that I have personally assessed this patient and that this prescription is my clinical decision.`,
    attestedAt: doc.issuedAt,
    practitionerName: name,
    licenseCouncil: profile.licenseCouncil,
    licenseNumber: profile.licenseNumber,
  };
}

async function checkWarnings(patientId, items, acknowledgeWarnings) {
  const warnings = await safetyWarnings(patientId, items);
  if (warnings.length && !acknowledgeWarnings) {
    throw Object.assign(errors.conflict('Please review these warnings before issuing the prescription.', 'PRESCRIPTION_WARNINGS'), { details: warnings });
  }
  return warnings;
}

export async function createPrescription(doctorId, appointmentId, { items, notes, validDays, acknowledgeWarnings }) {
  const profile = await prescriberContext(doctorId);
  const appointment = await Appointment.findOne({ _id: appointmentId, practitioner: doctorId }).lean();
  if (!appointment) throw errors.notFound('Appointment');
  if (!['confirmed', 'completed'].includes(appointment.status)) throw errors.invalidState('Prescriptions can only be written for confirmed or completed appointments.');
  if (Date.now() < appointment.startAt.getTime() - EARLY_START_MS) throw errors.invalidState('Prescriptions can be written from 30 minutes before the appointment.');
  const warnings = await checkWarnings(appointment.patient, items, acknowledgeWarnings);

  const _id = new mongoose.Types.ObjectId();
  const issuedAt = new Date();
  const doc = {
    _id,
    referenceCode: referenceCode('RX'),
    chainId: _id,
    version: 1,
    patient: appointment.patient,
    practitioner: doctorId,
    practitionerProfile: profile._id,
    appointment: appointment._id,
    organization: appointment.organization,
    items,
    notes,
    issuedAt,
    validUntil: new Date(issuedAt.getTime() + validDays * 86_400_000),
    acknowledgedWarnings: warnings,
  };
  doc.attestation = attestationFor(profile, doc);
  doc.attestation.contentHash = contentHashOf(doc);
  const created = await Prescription.create(doc);
  await notify(appointment.patient, {
    category: 'prescription',
    type: 'prescription.issued',
    title: 'New prescription',
    body: `${doc.attestation.practitionerName} issued a prescription (${doc.referenceCode}).`,
    link: `/patient/prescriptions/${created._id}`,
    sensitive: true,
  });
  return hydrate(created.toObject());
}

async function ownActivePrescription(doctorId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Prescription');
  const p = await Prescription.findOne({ _id: id, practitioner: doctorId }).lean();
  if (!p) throw errors.notFound('Prescription');
  if (p.status !== 'active') throw errors.invalidState(`This prescription is ${p.status} and cannot be changed.`);
  return p;
}

export async function amendPrescription(doctorId, id, { items, notes, validDays, reason, acknowledgeWarnings }) {
  const profile = await prescriberContext(doctorId);
  const current = await ownActivePrescription(doctorId, id);
  const warnings = await checkWarnings(current.patient, items, acknowledgeWarnings);
  const issuedAt = new Date();
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    referenceCode: current.referenceCode,
    chainId: current.chainId,
    version: current.version + 1,
    previousVersion: current._id,
    patient: current.patient,
    practitioner: doctorId,
    practitionerProfile: profile._id,
    appointment: current.appointment,
    organization: current.organization,
    items,
    notes,
    issuedAt,
    validUntil: new Date(issuedAt.getTime() + validDays * 86_400_000),
    amendReason: reason,
    acknowledgedWarnings: warnings,
  };
  doc.attestation = attestationFor(profile, doc);
  doc.attestation.contentHash = contentHashOf(doc);

  // Supersede first (conditionally) so two concurrent amendments cannot both succeed.
  const superseded = await Prescription.findOneAndUpdate({ _id: current._id, status: 'active' }, { $set: { status: 'superseded', supersededAt: issuedAt } });
  if (!superseded) throw errors.conflict('This prescription was changed by someone else. Please refresh.', 'STALE_PRESCRIPTION');
  let created;
  try {
    created = await Prescription.create(doc);
  } catch (err) {
    await Prescription.updateOne({ _id: current._id }, { $set: { status: 'active' }, $unset: { supersededAt: 1 } });
    throw err;
  }
  await notify(current.patient, {
    category: 'prescription',
    type: 'prescription.amended',
    title: 'Prescription updated',
    body: `Your prescription ${doc.referenceCode} was updated (version ${doc.version}).`,
    link: `/patient/prescriptions/${created._id}`,
    sensitive: true,
  });
  // Medication reminders built on the old version pause until the patient reviews them.
  await emitEventAndWait(EVENTS.PRESCRIPTION_AMENDED, { previous: current, current: created.toObject() }).catch((err) =>
    logger.error({ err, prescriptionId: String(current._id) }, 'Prescription amendment listeners failed'),
  );
  return hydrate(created.toObject());
}

export async function revokePrescription(doctorId, id, { reason }) {
  await prescriberContext(doctorId);
  const current = await ownActivePrescription(doctorId, id);
  const updated = await Prescription.findOneAndUpdate(
    { _id: current._id, status: 'active' },
    { $set: { status: 'revoked', revokedAt: new Date(), revokedReason: reason } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw errors.conflict('This prescription was changed by someone else. Please refresh.', 'STALE_PRESCRIPTION');
  await notify(current.patient, {
    category: 'prescription',
    type: 'prescription.revoked',
    title: 'Prescription cancelled',
    body: `Your prescription ${current.referenceCode} was cancelled by the doctor. Do not use it.`,
    link: `/patient/prescriptions/${current._id}`,
    sensitive: true,
  });
  // Medication reminders built on it stop.
  await emitEventAndWait(EVENTS.PRESCRIPTION_REVOKED, updated).catch((err) =>
    logger.error({ err, prescriptionId: String(current._id) }, 'Prescription revocation listeners failed'),
  );
  return hydrate(updated);
}

// ----- Reading -----

/**
 * Who may read a prescription: the patient, the prescribing doctor, or a doctor the patient
 * shares prescriptions with. Returns the access basis so callers can audit it.
 */
export async function getReadable(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Prescription');
  const p = await Prescription.findById(id).lean();
  if (!p) throw errors.notFound('Prescription');
  if (String(p.patient) === String(userId)) return { prescription: p, basis: 'patient' };
  if (String(p.practitioner) === String(userId)) return { prescription: p, basis: 'prescriber' };
  if (await hasConsent(userId, p.patient, 'prescriptions')) return { prescription: p, basis: 'consent' };
  throw errors.notFound('Prescription');
}

export async function getOne(userId, id) {
  const { prescription, basis } = await getReadable(userId, id);
  return { data: await hydrate(prescription), basis, prescription };
}

export async function getVersions(userId, id) {
  const { prescription, basis } = await getReadable(userId, id);
  const versions = await Prescription.find({ chainId: prescription.chainId }).sort({ version: -1 }).lean();
  return { data: await hydrate(versions), basis, prescription };
}

export async function listForPatient(patientId, { status, page, limit }) {
  const filter = { patient: patientId, status: status === 'all' ? { $ne: 'superseded' } : (status ?? 'active') };
  const { items, meta } = await paginate(Prescription, filter, { page, limit, sort: { issuedAt: -1 } });
  return { items: await hydrate(items), meta };
}

export async function listForDoctor(doctorId, { page, limit }) {
  const { items, meta } = await paginate(Prescription, { practitioner: doctorId, status: { $ne: 'superseded' } }, { page, limit, sort: { issuedAt: -1 } });
  return { items: await hydrate(items), meta };
}

export async function listForAppointment(userId, appointmentId) {
  const appointment = await Appointment.findById(appointmentId).select('patient practitioner').lean();
  if (!appointment || ![String(appointment.patient), String(appointment.practitioner)].includes(String(userId))) throw errors.notFound('Appointment');
  const items = await Prescription.find({ appointment: appointmentId, status: { $ne: 'superseded' } }).sort({ issuedAt: -1 }).lean();
  return hydrate(items);
}
