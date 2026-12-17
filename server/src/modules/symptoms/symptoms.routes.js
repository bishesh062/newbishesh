import { Router } from 'express';
import { bestEffortAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { ROLES } from '../../common/permissions.js';
import * as service from './symptoms.service.js';
import { assessSchema, extractSchema } from './symptoms.validators.js';

export const symptomsRouter = Router();

/** Public: the symptom list and danger-sign questions (no login needed). */
symptomsRouter.get('/catalog', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ data: await service.getCatalog() });
});

/** Public: recognises symptoms in a description, on this server only. Nothing is stored. */
symptomsRouter.post('/extract', validate({ body: extractSchema }), (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: service.extract(req.body.text) });
});

/** Public: urgency guidance. Saved to history only for a signed-in patient who asks to save it.
 *  An expired or unusable session never blocks the guidance: the check runs anonymously instead. */
symptomsRouter.post('/assess', bestEffortAuth, validate({ body: assessSchema }), async (req, res) => {
  const canSave = Boolean(req.auth?.roles?.includes(ROLES.PATIENT));
  const data = await service.assess(req.body, { userId: req.auth?.userId, save: req.body.save && canSave });
  res.set('Cache-Control', 'no-store');
  res.json({ data });
});
