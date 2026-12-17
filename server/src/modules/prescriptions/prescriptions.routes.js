import { Router } from 'express';
import { requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import { paginationQuery } from '../../common/validation.js';
import { recordAudit } from '../audit/audit.service.js';
import { PatientProfile } from '../patients/patientProfile.model.js';
import { ageFrom } from '../patients/patients.service.js';
import { renderPrescriptionPdf } from './prescriptionPdf.js';
import * as service from './prescriptions.service.js';
import * as v from './prescriptions.validators.js';

const auditRead = (req, action, p, basis) =>
  basis === 'patient' ? null : recordAudit(req, { action, resourceType: 'prescription', resourceId: p._id, subjectPatient: p.patient, metadata: { basis } });

/** /api/prescriptions (authenticated) */
export const prescriptionsRouter = Router();

prescriptionsRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  const { data, basis, prescription } = await service.getOne(req.auth.userId, req.params.id);
  await auditRead(req, 'prescription.view', prescription, basis);
  res.json({ data: { ...data, viewerRole: basis } });
});

prescriptionsRouter.get('/:id/versions', validate({ params: v.idParams }), async (req, res) => {
  const { data, basis, prescription } = await service.getVersions(req.auth.userId, req.params.id);
  await auditRead(req, 'prescription.versions.view', prescription, basis);
  res.json({ data });
});

prescriptionsRouter.get('/:id/pdf', validate({ params: v.idParams }), async (req, res) => {
  const { data, basis, prescription } = await service.getOne(req.auth.userId, req.params.id);
  await recordAudit(req, { action: 'prescription.pdf', resourceType: 'prescription', resourceId: prescription._id, subjectPatient: prescription.patient, metadata: { basis } });
  const patient = await PatientProfile.findOne({ user: prescription.patient }).select('dateOfBirth sex').lean();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="prescription-${data.referenceCode}-v${data.version}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  renderPrescriptionPdf(data, { patientAge: ageFrom(patient?.dateOfBirth), patientSex: patient?.sex }).pipe(res);
});

prescriptionsRouter.post('/:id/amend', requireRole(ROLES.DOCTOR), validate({ params: v.idParams, body: v.amendPrescriptionSchema }), async (req, res) => {
  const data = await service.amendPrescription(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: 'prescription.amend', resourceType: 'prescription', resourceId: data.id, subjectPatient: data.patient.id, metadata: { previous: req.params.id, reason: req.body.reason, warnings: data.acknowledgedWarnings?.length } });
  res.status(201).json({ data });
});

prescriptionsRouter.post('/:id/revoke', requireRole(ROLES.DOCTOR), validate({ params: v.idParams, body: v.revokeSchema }), async (req, res) => {
  const data = await service.revokePrescription(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: 'prescription.revoke', resourceType: 'prescription', resourceId: data.id, subjectPatient: data.patient.id, metadata: { reason: req.body.reason } });
  res.json({ data });
});

/** /api/appointments/:id/prescriptions */
export const appointmentPrescriptionsRouter = Router({ mergeParams: true });

appointmentPrescriptionsRouter.get('/', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.listForAppointment(req.auth.userId, req.params.id) });
});

appointmentPrescriptionsRouter.post('/', requireRole(ROLES.DOCTOR), validate({ params: v.idParams, body: v.createPrescriptionSchema }), async (req, res) => {
  const data = await service.createPrescription(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: 'prescription.create', resourceType: 'prescription', resourceId: data.id, subjectPatient: data.patient.id, metadata: { appointment: req.params.id, items: data.items.length } });
  res.status(201).json({ data });
});

/** /api/patients/me/prescriptions */
export const patientPrescriptionsRouter = Router();
patientPrescriptionsRouter.use(requireRole(ROLES.PATIENT));
patientPrescriptionsRouter.get('/', validate({ query: v.listQuery }), async (req, res) => {
  const { items, meta } = await service.listForPatient(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

/** /api/doctors/me/prescriptions */
export const doctorPrescriptionsRouter = Router();
doctorPrescriptionsRouter.use(requireRole(ROLES.DOCTOR));
doctorPrescriptionsRouter.get('/', validate({ query: paginationQuery }), async (req, res) => {
  const { items, meta } = await service.listForDoctor(req.auth.userId, req.query);
  res.json({ data: items, meta });
});
