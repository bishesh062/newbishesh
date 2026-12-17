import { Router } from 'express';
import { requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import { objectId } from '../../common/validation.js';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.service.js';
import * as service from './consultations.service.js';
import { saveConsultationSchema } from './consultations.validators.js';

const params = z.object({ id: objectId });

/** /api/appointments/:id/consultation */
export const consultationRouter = Router({ mergeParams: true });

consultationRouter.get('/', validate({ params }), async (req, res) => {
  const { consultation } = await service.getForAppointment(req.auth.userId, req.params.id);
  res.json({ data: consultation ? service.serializeConsultation(consultation) : null });
});

consultationRouter.put('/', requireRole(ROLES.DOCTOR), validate({ params, body: saveConsultationSchema }), async (req, res) => {
  const c = await service.saveConsultation(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: req.body.amendmentReason ? 'consultation.amend' : 'consultation.save', resourceType: 'consultation', resourceId: c._id, subjectPatient: c.patient, metadata: req.body.amendmentReason ? { reason: req.body.amendmentReason } : undefined });
  res.json({ data: service.serializeConsultation(c) });
});

consultationRouter.post('/finalize', requireRole(ROLES.DOCTOR), validate({ params }), async (req, res) => {
  const c = await service.finalizeConsultation(req.auth.userId, req.params.id);
  await recordAudit(req, { action: 'consultation.finalize', resourceType: 'consultation', resourceId: c._id, subjectPatient: c.patient });
  res.json({ data: service.serializeConsultation(c) });
});
