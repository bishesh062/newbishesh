import { Router } from 'express';
import { DateTime } from 'luxon';
import { requireRole, requireVerifiedEmail } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { PERMISSIONS, ROLES } from '../../common/permissions.js';
import { env } from '../../config/env.js';
import { recordAudit } from '../audit/audit.service.js';
import { orgAccess } from '../organizations/orgAccess.middleware.js';
import { serializeAssessment } from '../symptoms/symptoms.service.js';
import { SymptomAssessment } from '../symptoms/symptomAssessment.model.js';
import { errors } from '../../common/errors.js';
import * as service from './appointments.service.js';
import * as v from './appointments.validators.js';

/** Public: GET /api/doctors/:id/slots */
export const slotsRouter = Router({ mergeParams: true });
slotsRouter.get('/', validate({ params: v.idParams, query: v.slotsQuery }), async (req, res) => {
  const today = DateTime.now().setZone(env.DEFAULT_TIMEZONE).toISODate();
  const from = req.query.from ?? today;
  const to = req.query.to ?? DateTime.fromISO(from).plus({ days: 13 }).toISODate();
  res.set('Cache-Control', 'no-store');
  res.json({ data: await service.getSlotsForDoctor(req.params.id, { from, to }), meta: { timezone: env.DEFAULT_TIMEZONE } });
});

/** /api/appointments (authenticated) */
export const appointmentsRouter = Router();

appointmentsRouter.post('/', requireRole(ROLES.PATIENT), requireVerifiedEmail, validate({ body: v.bookSchema }), async (req, res) => {
  const appointment = await service.bookAppointment(req.auth.userId, req.body);
  await recordAudit(req, { action: 'appointment.book', resourceType: 'appointment', resourceId: appointment._id, subjectPatient: req.auth.userId });
  res.status(201).json({ data: service.serializeAppointment(appointment, 'patient') });
});

appointmentsRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  const { appointment, viewer } = await service.getForParticipant(req.auth.userId, req.params.id);
  if (viewer === 'doctor') {
    await recordAudit(req, { action: 'appointment.view', resourceType: 'appointment', resourceId: appointment._id, subjectPatient: appointment.patient._id });
  }
  res.json({ data: { ...service.serializeAppointment(appointment, viewer), viewerRole: viewer } });
});

/** The symptom check the patient attached when booking (attaching it is the patient's choice to share). */
appointmentsRouter.get('/:id/assessment', validate({ params: v.idParams }), async (req, res) => {
  const { appointment, viewer } = await service.getForParticipant(req.auth.userId, req.params.id);
  if (!appointment.symptomAssessment) throw errors.notFound('Assessment');
  const assessment = await SymptomAssessment.findById(appointment.symptomAssessment).lean();
  if (!assessment) throw errors.notFound('Assessment');
  if (viewer === 'doctor') {
    await recordAudit(req, { action: 'assessment.view', resourceType: 'symptom_assessment', resourceId: assessment._id, subjectPatient: appointment.patient._id });
  }
  res.json({ data: serializeAssessment(assessment) });
});

appointmentsRouter.post('/:id/:action', validate({ params: v.actionParams, body: v.actionBody }), async (req, res) => {
  const appointment = await service.changeStatus(req.auth.userId, req.params.id, req.params.action, req.body);
  const viewer = String(appointment.practitioner) === req.auth.userId ? 'doctor' : 'patient';
  await recordAudit(req, { action: `appointment.${req.params.action}`, resourceType: 'appointment', resourceId: appointment._id, subjectPatient: appointment.patient._id, metadata: req.body.reason ? { reason: req.body.reason } : undefined });
  res.json({ data: { ...service.serializeAppointment(appointment, viewer), viewerRole: viewer } });
});

/** /api/patients/me/appointments */
export const patientAppointmentsRouter = Router();
patientAppointmentsRouter.use(requireRole(ROLES.PATIENT));
patientAppointmentsRouter.get('/', validate({ query: v.patientListQuery }), async (req, res) => {
  const { items, meta } = await service.listForPatient(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

/** /api/doctors/me/appointments */
export const doctorAppointmentsRouter = Router();
doctorAppointmentsRouter.use(requireRole(ROLES.DOCTOR));
doctorAppointmentsRouter.get('/', validate({ query: v.rangeListQuery }), async (req, res) => {
  const { items, meta } = await service.listForDoctor(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

/** /api/organizations/:orgId/appointments — scheduling view for hospital staff (no health details). */
export const orgAppointmentsRouter = Router({ mergeParams: true });
orgAppointmentsRouter.get('/', orgAccess(PERMISSIONS.HOSPITAL_APPOINTMENTS_VIEW, { types: ['hospital'] }), validate({ query: v.rangeListQuery }), async (req, res) => {
  const { items, meta } = await service.listForOrganization(req.org._id, req.query);
  res.json({ data: items, meta });
});
