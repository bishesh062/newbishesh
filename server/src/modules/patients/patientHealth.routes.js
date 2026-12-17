/**
 * The patient's own health information: /api/patients/me/...
 *   consents      who may see what (grant / revoke)
 *   access-log    who looked at my information
 *   records       uploaded documents
 *   assessments   saved symptom checks
 *   consultations finalised visit notes
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import { objectId, paginationQuery } from '../../common/validation.js';
import { recordAudit } from '../audit/audit.service.js';
import { CONSENT_SCOPES } from '../consents/consent.model.js';
import * as consents from '../consents/consents.service.js';
import * as records from '../records/records.service.js';
import { createRecordSchema, listRecordsQuery, updateRecordSchema } from '../records/records.validators.js';
import * as symptoms from '../symptoms/symptoms.service.js';
import * as consultations from '../consultations/consultations.service.js';
import { uploadSingle } from '../files/upload.middleware.js';
import { deleteStoredFile, storeUpload } from '../files/files.service.js';

export const patientHealthRouter = Router();
patientHealthRouter.use(requireRole(ROLES.PATIENT));

const idParams = z.object({ id: objectId });

// ----- Consents -----
patientHealthRouter.get('/consents', async (req, res) => {
  res.json({ data: await consents.listConsentsForPatient(req.auth.userId) });
});

patientHealthRouter.post(
  '/consents',
  validate({
    body: z.object({
      practitionerProfileId: objectId,
      scopes: z.array(z.enum(CONSENT_SCOPES)).min(1).max(CONSENT_SCOPES.length),
      expiresInDays: z.number().int().min(1).max(365).optional(),
    }),
  }),
  async (req, res) => {
    const { practitionerProfileId, scopes, expiresInDays } = req.body;
    const consent = await consents.grantConsent(req.auth.userId, { practitionerProfileId, scopes, expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null });
    await recordAudit(req, { action: 'consent.grant', resourceType: 'consent', resourceId: consent._id, subjectPatient: req.auth.userId, metadata: { scopes, expiresInDays } });
    const list = await consents.listConsentsForPatient(req.auth.userId);
    res.status(201).json({ data: list.find((c) => c.id === String(consent._id)) });
  },
);

patientHealthRouter.delete('/consents/:id', validate({ params: idParams }), async (req, res) => {
  const consent = await consents.revokeConsent(req.auth.userId, req.params.id);
  await recordAudit(req, { action: 'consent.revoke', resourceType: 'consent', resourceId: consent._id, subjectPatient: req.auth.userId });
  res.status(204).end();
});

patientHealthRouter.get('/access-log', validate({ query: paginationQuery }), async (req, res) => {
  const { items, meta } = await consents.accessLogForPatient(req.auth.userId, req.query);
  // Patients see who accessed what and when — not internal details such as IP addresses.
  res.json({
    data: items.map((e) => ({ id: e.id, action: e.action, resourceType: e.resourceType, outcome: e.outcome, actor: e.actor ? { name: e.actor.name } : null, actorRoles: e.actorRoles, createdAt: e.createdAt })),
    meta,
  });
});

// ----- Records -----
patientHealthRouter.get('/records', validate({ query: paginationQuery.extend(listRecordsQuery.shape) }), async (req, res) => {
  const { items, meta } = await records.listRecords(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

patientHealthRouter.post('/records', uploadSingle('file', { kinds: ['pdf', 'image'] }), validate({ body: createRecordSchema }), async (req, res) => {
  const file = await storeUpload(req.file, { owner: req.auth.userId, purpose: 'medical_record' });
  try {
    const record = await records.createRecord(req.auth.userId, file, req.body);
    await recordAudit(req, { action: 'record.upload', resourceType: 'medical_record', resourceId: record.id, subjectPatient: req.auth.userId });
    res.status(201).json({ data: record });
  } catch (err) {
    await deleteStoredFile(file._id);
    throw err;
  }
});

patientHealthRouter.patch('/records/:id', validate({ params: idParams, body: updateRecordSchema }), async (req, res) => {
  res.json({ data: await records.updateRecord(req.auth.userId, req.params.id, req.body) });
});

patientHealthRouter.delete('/records/:id', validate({ params: idParams }), async (req, res) => {
  await records.deleteRecord(req.auth.userId, req.params.id);
  await recordAudit(req, { action: 'record.delete', resourceType: 'medical_record', resourceId: req.params.id, subjectPatient: req.auth.userId });
  res.status(204).end();
});

// ----- Symptom checks -----
patientHealthRouter.get('/assessments', validate({ query: paginationQuery }), async (req, res) => {
  const { items, meta } = await symptoms.listAssessments(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

patientHealthRouter.get('/assessments/:id', validate({ params: idParams }), async (req, res) => {
  res.json({ data: await symptoms.getAssessment(req.auth.userId, req.params.id) });
});

patientHealthRouter.delete('/assessments/:id', validate({ params: idParams }), async (req, res) => {
  await symptoms.deleteAssessment(req.auth.userId, req.params.id);
  res.status(204).end();
});

// ----- Visit notes -----
patientHealthRouter.get('/consultations', async (req, res) => {
  res.json({ data: await consultations.listForPatient(req.auth.userId) });
});
