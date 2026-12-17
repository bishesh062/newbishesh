import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/middleware/validate.js';
import { objectId, text, webUrl } from '../../common/validation.js';
import { PROVINCE_NAMES } from '../../common/nepal.js';
import { recordAudit } from '../audit/audit.service.js';
import { EMERGENCY_CATEGORIES } from './emergencyContact.model.js';
import * as service from './emergency.service.js';
import { nearbyHospitalsHandler } from '../maps/maps.routes.js';

/** Public, no login: /api/emergency */
export const emergencyRouter = Router();

emergencyRouter.get(
  '/contacts',
  validate({ query: z.object({ province: z.enum(PROVINCE_NAMES).optional(), district: z.string().trim().max(60).optional() }) }),
  async (req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ data: await service.listPublicContacts(req.query) });
  },
);

// Same as GET /api/hospitals/nearby (kept so the emergency API is complete on its own).
emergencyRouter.get('/hospitals/nearby', ...nearbyHospitalsHandler);

// ----- Admin: mounted under /api/admin/emergency-contacts (admin auth applied there) -----

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{3,15}$/, 'Enter a phone number or short code (digits only)'));

const contactFields = {
  name: z.string().trim().min(2).max(120),
  category: z.enum(EMERGENCY_CATEGORIES),
  phone,
  alternatePhones: z.array(phone).max(5).default([]),
  description: text(500).optional(),
  available24x7: z.boolean().default(false),
  coverage: z
    .object({ scope: z.enum(['national', 'province', 'district']), province: z.enum(PROVINCE_NAMES).optional(), district: z.string().trim().max(60).optional() })
    .refine((c) => c.scope !== 'province' || c.province, { message: 'Choose the province', path: ['province'] })
    .refine((c) => c.scope !== 'district' || c.district, { message: 'Choose the district', path: ['district'] })
    .default({ scope: 'national' }),
  source: z.object({ name: text(160).optional(), url: webUrl().optional().or(z.literal('').transform(() => undefined)) }).optional(),
  displayOrder: z.number().int().min(0).max(1000).default(100),
  active: z.boolean().default(true),
};

export const emergencyAdminRouter = Router();
const idParams = z.object({ id: objectId });

emergencyAdminRouter.get('/', async (req, res) => {
  res.json({ data: await service.listAllContacts() });
});

emergencyAdminRouter.post('/', validate({ body: z.object(contactFields) }), async (req, res) => {
  const data = await service.createContact(req.auth.userId, req.body);
  await recordAudit(req, { action: 'admin.emergency_contact.create', resourceType: 'emergency_contact', resourceId: data.id, metadata: { name: data.name, phone: data.phone } });
  res.status(201).json({ data });
});

emergencyAdminRouter.patch('/:id', validate({ params: idParams, body: z.object(contactFields).partial() }), async (req, res) => {
  const data = await service.updateContact(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: 'admin.emergency_contact.update', resourceType: 'emergency_contact', resourceId: data.id, metadata: { changes: Object.keys(req.body) } });
  res.json({ data });
});

emergencyAdminRouter.post(
  '/:id/verification',
  validate({ params: idParams, body: z.object({ verified: z.boolean(), sourceName: text(160).optional(), sourceUrl: webUrl().optional(), notes: text(500).optional() }) }),
  async (req, res) => {
    const data = await service.setVerification(req.auth.userId, req.params.id, req.body);
    await recordAudit(req, { action: req.body.verified ? 'admin.emergency_contact.verify' : 'admin.emergency_contact.unverify', resourceType: 'emergency_contact', resourceId: data.id, metadata: { source: data.source } });
    res.json({ data });
  },
);
