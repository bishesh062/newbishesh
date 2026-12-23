/**
 * /api/admin/specializations — manage the list of specialisations (Super Admin; mounted by the
 * admin router). The public list is part of GET /api/meta.
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/middleware/validate.js';
import { objectId, requiredText } from '../../common/validation.js';
import { recordAudit } from '../audit/audit.service.js';
import * as service from './specializations.service.js';

export const specializationsAdminRouter = Router();

const createSchema = z.object({ name: requiredText(80, 'Name'), sortOrder: z.number().int().min(0).max(100_000).optional() });
const updateSchema = z
  .object({ active: z.boolean(), sortOrder: z.number().int().min(0).max(100_000) })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Nothing to update');

specializationsAdminRouter.get('/', async (req, res) => {
  res.json({ data: await service.adminList() });
});

specializationsAdminRouter.post('/', validate({ body: createSchema }), async (req, res) => {
  const s = await service.create(req.auth.userId, req.body);
  await recordAudit(req, { action: 'admin.specialization.create', resourceType: 'specialization', resourceId: s.id, metadata: { name: s.name } });
  res.status(201).json({ data: s });
});

specializationsAdminRouter.patch('/:id', validate({ params: z.object({ id: objectId }), body: updateSchema }), async (req, res) => {
  const s = await service.update(req.params.id, req.body);
  await recordAudit(req, { action: 'admin.specialization.update', resourceType: 'specialization', resourceId: s.id, metadata: { name: s.name, ...req.body } });
  res.json({ data: s });
});
