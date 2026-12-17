/**
 * A doctor's view of one patient: /api/doctors/me/patients/...
 * Everything beyond the doctor's own appointments requires the patient's active consent for
 * that kind of information, and every read is written to the audit log (the patient can see it).
 */
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import { objectId, paginationQuery } from '../../common/validation.js';
import { recordAudit } from '../audit/audit.service.js';
import { assertConsent, findActiveConsent, listPatientsForDoctor, serializeConsent } from '../consents/consents.service.js';
import { getProfile } from '../patients/patients.service.js';
import { listRecords } from '../records/records.service.js';
import { listAssessments } from '../symptoms/symptoms.service.js';
import * as prescriptions from '../prescriptions/prescriptions.service.js';
import * as consultations from '../consultations/consultations.service.js';
import { Appointment } from '../appointments/appointment.model.js';
import { serializeAppointment } from '../appointments/appointments.service.js';
import { User } from '../users/user.model.js';
import { errors } from '../../common/errors.js';

export const carePatientsRouter = Router();
carePatientsRouter.use(requireRole(ROLES.DOCTOR));

const params = z.object({ patientId: objectId });

/** Patients who share information with me, plus patients I have appointments with. */
carePatientsRouter.get('/', async (req, res) => {
  const [consents, appointmentPatients] = await Promise.all([
    listPatientsForDoctor(req.auth.userId),
    Appointment.aggregate([
      { $match: { practitioner: new mongoose.Types.ObjectId(req.auth.userId) } },
      { $group: { _id: '$patient', lastAppointment: { $max: '$startAt' }, count: { $sum: 1 } } },
      { $sort: { lastAppointment: -1 } },
      { $limit: 500 },
    ]),
  ]);
  const users = await User.find({ _id: { $in: appointmentPatients.map((a) => a._id) } }).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  const byPatient = new Map();
  for (const a of appointmentPatients) {
    byPatient.set(String(a._id), { id: String(a._id), name: names.get(String(a._id)) ?? 'Patient', appointmentCount: a.count, lastAppointment: a.lastAppointment, sharedScopes: [], consentExpiresAt: null });
  }
  for (const c of consents) {
    const entry = byPatient.get(c.patient.id) ?? { id: c.patient.id, name: c.patient.name, appointmentCount: 0, lastAppointment: null };
    byPatient.set(c.patient.id, { ...entry, sharedScopes: c.scopes, consentExpiresAt: c.expiresAt });
  }
  res.json({ data: [...byPatient.values()] });
});

/** Summary: what the patient shares with me and our appointments together. */
carePatientsRouter.get('/:patientId', validate({ params }), async (req, res) => {
  const { patientId } = req.params;
  const [consent, appointments, user] = await Promise.all([
    findActiveConsent(req.auth.userId, patientId),
    Appointment.find({ practitioner: req.auth.userId, patient: patientId }).sort({ startAt: -1 }).limit(50).populate([{ path: 'practitionerProfile', select: 'displayName title specialization photo' }, { path: 'patient', select: 'name phone' }, { path: 'organization', select: 'name address.district address.municipality' }]).lean(),
    User.findById(patientId).select('name').lean(),
  ]);
  if (!user || (!consent && !appointments.length)) throw errors.notFound('Patient');
  let profile = null;
  if (consent?.scopes.includes('profile')) {
    profile = await getProfile(patientId).catch(() => null);
    await recordAudit(req, { action: 'patient.profile.view', resourceType: 'patient_profile', resourceId: patientId, subjectPatient: patientId });
  }
  res.json({
    data: {
      patient: { id: patientId, name: user.name },
      consent: consent ? serializeConsent(consent) : null,
      profile,
      appointments: appointments.map((a) => serializeAppointment(a, 'doctor')),
    },
  });
});

carePatientsRouter.get('/:patientId/records', validate({ params, query: paginationQuery }), async (req, res) => {
  await assertConsent(req.auth.userId, req.params.patientId, 'records');
  const { items, meta } = await listRecords(req.params.patientId, req.query);
  await recordAudit(req, { action: 'patient.records.list', resourceType: 'medical_record', subjectPatient: req.params.patientId });
  res.json({ data: items, meta });
});

carePatientsRouter.get('/:patientId/prescriptions', validate({ params, query: paginationQuery }), async (req, res) => {
  await assertConsent(req.auth.userId, req.params.patientId, 'prescriptions');
  const { items, meta } = await prescriptions.listForPatient(req.params.patientId, { ...req.query, status: 'all' });
  await recordAudit(req, { action: 'patient.prescriptions.list', resourceType: 'prescription', subjectPatient: req.params.patientId });
  res.json({ data: items, meta });
});

carePatientsRouter.get('/:patientId/assessments', validate({ params, query: paginationQuery }), async (req, res) => {
  await assertConsent(req.auth.userId, req.params.patientId, 'assessments');
  const { items, meta } = await listAssessments(req.params.patientId, req.query);
  await recordAudit(req, { action: 'patient.assessments.list', resourceType: 'symptom_assessment', subjectPatient: req.params.patientId });
  res.json({ data: items, meta });
});

carePatientsRouter.get('/:patientId/consultations', validate({ params }), async (req, res) => {
  await assertConsent(req.auth.userId, req.params.patientId, 'consultations');
  const items = await consultations.listForPatient(req.params.patientId);
  await recordAudit(req, { action: 'patient.consultations.list', resourceType: 'consultation', subjectPatient: req.params.patientId });
  res.json({ data: items });
});
