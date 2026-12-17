/**
 * /api/medicines            — public search and detail (published entries only)
 * /api/medicines/:id/availability — where verified pharmacies report it in stock, with prices
 * /api/admin/medicines      — administrator maintenance (mounted by the admin router)
 */
import { Router } from 'express';
import { validate } from '../../common/middleware/validate.js';
import { recordAudit } from '../audit/audit.service.js';
import { availabilityForMedicine } from '../inventory/inventory.service.js';
import * as service from './medicines.service.js';
import * as v from './medicines.validators.js';

export const medicinesRouter = Router();

medicinesRouter.get('/', validate({ query: v.searchQuery }), async (req, res) => {
  const { prescription, ...rest } = req.query;
  const requiresPrescription = prescription ? prescription === 'rx' : undefined;
  res.set('Cache-Control', 'public, max-age=60');
  const { items, meta } = await service.searchPublished({ ...rest, requiresPrescription });
  res.json({ data: items, meta });
});

medicinesRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: service.serializeMedicine(await service.getPublished(req.params.id)) });
});

medicinesRouter.get('/:id/availability', validate({ params: v.idParams, query: v.availabilityQuery }), async (req, res) => {
  await service.getPublished(req.params.id);
  res.set('Cache-Control', 'no-store');
  res.json({ data: await availabilityForMedicine(req.params.id, req.query) });
});

// ----- Administration (authenticate + super_admin applied by the admin router) -----

export const medicinesAdminRouter = Router();

medicinesAdminRouter.get('/', validate({ query: v.adminListQuery }), async (req, res) => {
  const { items, meta } = await service.adminList(req.query);
  res.json({ data: items, meta });
});

medicinesAdminRouter.post('/', validate({ body: v.createMedicineSchema }), async (req, res) => {
  const m = await service.create(req.auth.userId, req.body);
  await recordAudit(req, { action: 'admin.medicine.create', resourceType: 'medicine', resourceId: m._id, metadata: { status: m.status } });
  res.status(201).json({ data: service.serializeMedicine(m, { admin: true }) });
});

medicinesAdminRouter.patch('/:id', validate({ params: v.idParams, body: v.updateMedicineSchema }), async (req, res) => {
  const m = await service.update(req.auth.userId, req.params.id, req.body);
  await recordAudit(req, { action: 'admin.medicine.update', resourceType: 'medicine', resourceId: m._id, metadata: { fields: Object.keys(req.body), status: m.status } });
  res.json({ data: service.serializeMedicine(m, { admin: true }) });
});
