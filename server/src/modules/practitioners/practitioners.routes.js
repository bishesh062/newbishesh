import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { objectId, text } from '../../common/validation.js';
import { ROLES } from '../../common/permissions.js';
import { uploadSingle } from '../files/upload.middleware.js';
import { storeUpload } from '../files/files.service.js';
import { recordAudit } from '../audit/audit.service.js';
import * as affiliations from '../affiliations/affiliations.service.js';
import * as service from './practitioners.service.js';
import * as v from './practitioners.validators.js';
import { doctorAppointmentsRouter, slotsRouter } from '../appointments/appointments.routes.js';
import { doctorPrescriptionsRouter } from '../prescriptions/prescriptions.routes.js';
import { carePatientsRouter } from '../care/care.routes.js';

export const practitionersRouter = Router();

// ----- Public directory -----
practitionersRouter.get('/', validate({ query: v.searchDoctorsQuery }), async (req, res) => {
  const { items, meta } = await service.searchDoctors(req.query);
  res.json({ data: items, meta });
});

// ----- Signed-in user applies for a doctor profile -----
practitionersRouter.post('/profile', authenticate, validate({ body: v.createPractitionerProfileSchema }), async (req, res) => {
  const profile = await service.createProfileForUser(req.auth.user, req.body);
  res.status(201).json({ data: await service.serializePractitionerPrivate(profile.toObject()) });
});

// ----- Doctor self-service (/me) -----
const me = Router();
me.use(authenticate, requireRole(ROLES.DOCTOR));

me.get('/', async (req, res) => {
  const profile = await service.getOwnProfileDoc(req.auth.userId);
  res.json({ data: await service.serializePractitionerPrivate(profile.toObject()) });
});

me.patch('/', validate({ body: v.updatePractitionerSchema }), async (req, res) => {
  const profile = await service.updateOwnProfile(req.auth.userId, req.body);
  res.json({ data: await service.serializePractitionerPrivate(profile.toObject()) });
});

me.post('/credentials', uploadSingle('file', { kinds: ['pdf', 'image'] }), async (req, res) => {
  const file = await storeUpload(req.file, { owner: req.auth.userId, purpose: 'practitioner_credential' });
  const doc = await service.addCredential(req.auth.userId, file);
  await recordAudit(req, { action: 'practitioner.credential.upload', resourceType: 'file', resourceId: file._id });
  res.status(201).json({ data: doc });
});

me.delete('/credentials/:fileId', validate({ params: v.fileParams }), async (req, res) => {
  await service.removeCredential(req.auth.userId, req.params.fileId);
  res.status(204).end();
});

me.post('/photo', uploadSingle('file', { kinds: ['image'] }), async (req, res) => {
  const file = await storeUpload(req.file, { owner: req.auth.userId, purpose: 'public_image' });
  const profile = await service.setPhoto(req.auth.userId, file);
  res.status(201).json({ data: await service.serializePractitionerPrivate(profile.toObject()) });
});

me.post('/submit-verification', async (req, res) => {
  const profile = await service.submitForVerification(req.auth.user);
  await recordAudit(req, { action: 'practitioner.verification.submit', resourceType: 'practitioner', resourceId: profile._id });
  res.json({ data: await service.serializePractitionerPrivate(profile.toObject()) });
});

me.put('/availability', validate({ body: v.availabilitySchema }), async (req, res) => {
  const profile = await service.setAvailability(req.auth.userId, req.body);
  res.json({ data: await service.serializePractitionerPrivate(profile.toObject()) });
});

me.get('/affiliations', async (req, res) => {
  res.json({ data: await affiliations.listForPractitioner(req.auth.userId) });
});

me.post(
  '/affiliations',
  validate({ body: z.object({ organizationId: objectId, department: text(120).optional(), message: text(500).optional() }) }),
  async (req, res) => {
    const profile = await service.getOwnProfileDoc(req.auth.userId);
    res.status(201).json({ data: await affiliations.requestAffiliation(req.auth.user, profile, req.body) });
  },
);

me.post(
  '/affiliations/:affiliationId/:action',
  validate({ params: z.object({ affiliationId: objectId, action: z.enum(['accept', 'decline', 'end']) }) }),
  async (req, res) => {
    res.json({ data: await affiliations.respondAsPractitioner(req.auth.userId, req.params.affiliationId, req.params.action) });
  },
);

me.use('/appointments', doctorAppointmentsRouter);
me.use('/prescriptions', doctorPrescriptionsRouter);
me.use('/patients', carePatientsRouter);

practitionersRouter.use('/me', me);
practitionersRouter.use('/:id/slots', slotsRouter);

// ----- Public profile (after /me so "me" is never treated as an id) -----
practitionersRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.getPublicProfile(req.params.id) });
});
