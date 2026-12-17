import mongoose from 'mongoose';
import { Consent, CONSENT_SCOPES } from './consent.model.js';
import { PractitionerProfile } from '../practitioners/practitionerProfile.model.js';
import { User } from '../users/user.model.js';
import { errors } from '../../common/errors.js';
import { VERIFICATION_STATUS } from '../../common/permissions.js';
import { notify } from '../notifications/notifications.service.js';
import { listAuditLogs } from '../audit/audit.service.js';

const activeFilter = (now = new Date()) => ({ status: 'active', $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });

export function serializeConsent(c) {
  const doctor = c.granteeProfile?._id ? c.granteeProfile : null;
  const patient = c.patient?._id ? c.patient : null;
  const expired = c.status === 'active' && c.expiresAt && c.expiresAt <= new Date();
  return {
    id: String(c._id),
    scopes: c.scopes,
    status: expired ? 'expired' : c.status,
    expiresAt: c.expiresAt ?? null,
    grantedAt: c.grantedAt,
    revokedAt: c.revokedAt ?? null,
    appointmentId: c.appointment ? String(c.appointment) : null,
    doctor: doctor ? { profileId: String(doctor._id), displayName: doctor.displayName, title: doctor.title ?? null, specialization: doctor.specialization } : { profileId: String(c.granteeProfile) },
    patient: patient ? { id: String(patient._id), name: patient.name } : { id: String(c.patient) },
  };
}

/**
 * Grants (or widens/renews) access for one doctor. An existing active consent for the same doctor
 * is updated in place so there is only ever one.
 */
export async function grantConsent(patientId, { practitionerProfileId, scopes, expiresAt = null, appointmentId }) {
  const profile = await PractitionerProfile.findById(practitionerProfileId).lean();
  if (!profile || profile.verificationStatus !== VERIFICATION_STATUS.VERIFIED) throw errors.notFound('Verified doctor');
  if (String(profile.user) === String(patientId)) throw errors.badRequest('You cannot grant access to yourself.');
  const uniqueScopes = [...new Set(scopes)].filter((s) => CONSENT_SCOPES.includes(s));
  if (!uniqueScopes.length) throw errors.badRequest('Choose at least one type of information to share.');

  const update = { scopes: uniqueScopes, expiresAt, grantedAt: new Date(), granteeProfile: profile._id, ...(appointmentId ? { appointment: appointmentId } : {}) };
  let consent = await Consent.findOneAndUpdate({ patient: patientId, grantee: profile.user, status: 'active' }, { $set: update }, { returnDocument: 'after' });
  let created = false;
  if (!consent) {
    try {
      consent = await Consent.create({ patient: patientId, grantee: profile.user, ...update });
      created = true;
    } catch (err) {
      if (err?.code !== 11000) throw err;
      consent = await Consent.findOneAndUpdate({ patient: patientId, grantee: profile.user, status: 'active' }, { $set: update }, { returnDocument: 'after' });
    }
  }
  if (created) {
    const patient = await User.findById(patientId).select('name').lean();
    await notify(profile.user, {
      category: 'account',
      type: 'consent.granted',
      title: `${patient?.name ?? 'A patient'} shared health information with you`,
      body: 'You can now view the information they chose to share.',
      link: `/doctor/patients/${patientId}`,
      sensitive: true,
    });
  }
  return consent;
}

export async function revokeConsent(patientId, consentId) {
  if (!mongoose.isValidObjectId(consentId)) throw errors.notFound('Consent');
  const consent = await Consent.findOneAndUpdate(
    { _id: consentId, patient: patientId, status: 'active' },
    { $set: { status: 'revoked', revokedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!consent) throw errors.notFound('Active consent');
  return consent;
}

export async function listConsentsForPatient(patientId) {
  const items = await Consent.find({ patient: patientId }).sort({ status: 1, grantedAt: -1 }).limit(200).populate('granteeProfile', 'displayName title specialization').lean();
  return items.map(serializeConsent);
}

export async function findActiveConsent(granteeId, patientId) {
  return Consent.findOne({ grantee: granteeId, patient: patientId, ...activeFilter() }).lean();
}

export async function hasConsent(granteeId, patientId, scope) {
  const consent = await findActiveConsent(granteeId, patientId);
  return Boolean(consent?.scopes.includes(scope));
}

/** Throws 403 CONSENT_REQUIRED unless the doctor holds an active consent covering `scope`. */
export async function assertConsent(granteeId, patientId, scope) {
  if (!mongoose.isValidObjectId(patientId)) throw errors.notFound('Patient');
  if (!(await hasConsent(granteeId, patientId, scope))) {
    throw errors.forbidden('The patient has not shared this information with you.', 'CONSENT_REQUIRED');
  }
}

/** Patients who currently share something with this doctor. */
export async function listPatientsForDoctor(granteeId) {
  const items = await Consent.find({ grantee: granteeId, ...activeFilter() }).sort({ grantedAt: -1 }).limit(500).populate('patient', 'name').lean();
  return items.map(serializeConsent);
}

/** Who looked at the patient's information (from the audit log), excluding the patient themself. */
export async function accessLogForPatient(patientId, pagination) {
  return listAuditLogs({ subjectPatient: patientId, actor: { $ne: patientId } }, pagination);
}
