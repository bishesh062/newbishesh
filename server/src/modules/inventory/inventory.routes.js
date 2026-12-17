/**
 * /api/organizations/:orgId/inventory — pharmacy staff only, always scoped to that pharmacy.
 */
import { Router } from 'express';
import { validate } from '../../common/middleware/validate.js';
import { PERMISSIONS as P } from '../../common/permissions.js';
import { orgAccess } from '../organizations/orgAccess.middleware.js';
import { recordAudit } from '../audit/audit.service.js';
import * as medicines from '../medicines/medicines.service.js';
import { suggestMedicineSchema } from '../medicines/medicines.validators.js';
import * as service from './inventory.service.js';
import * as v from './inventory.validators.js';

export const orgInventoryRouter = Router({ mergeParams: true });
const pharmacy = { types: ['pharmacy'] };

orgInventoryRouter.get('/', orgAccess(P.PHARMACY_INVENTORY_VIEW, pharmacy), validate({ query: v.listQuery }), async (req, res) => {
  const { items, meta } = await service.listForOrganization(req.org._id, req.query);
  res.json({ data: items, meta });
});

orgInventoryRouter.get('/summary', orgAccess(P.PHARMACY_INVENTORY_VIEW, pharmacy), async (req, res) => {
  res.json({ data: await service.inventorySummary(req.org._id) });
});

orgInventoryRouter.get('/medicine-suggestions', orgAccess(P.PHARMACY_INVENTORY_VIEW, pharmacy), async (req, res) => {
  res.json({ data: await medicines.suggestionsForOrganization(req.org._id) });
});

orgInventoryRouter.post('/medicine-suggestions', orgAccess(P.PHARMACY_INVENTORY_MANAGE, pharmacy), validate({ body: suggestMedicineSchema }), async (req, res) => {
  const m = await medicines.suggest(req.org, req.auth.userId, req.body);
  await recordAudit(req, { action: 'medicine.suggest', resourceType: 'medicine', resourceId: m._id, organization: req.org._id });
  res.status(201).json({ data: medicines.serializeMedicine(m) });
});

orgInventoryRouter.post('/', orgAccess(P.PHARMACY_INVENTORY_MANAGE, pharmacy), validate({ body: v.createItemSchema }), async (req, res) => {
  const item = await service.createItem(req.org, req.auth.userId, req.body);
  await recordAudit(req, { action: 'inventory.item.create', resourceType: 'inventory_item', resourceId: item.id, organization: req.org._id, metadata: { quantity: item.quantity } });
  res.status(201).json({ data: item });
});

orgInventoryRouter.patch('/:itemId', orgAccess(P.PHARMACY_INVENTORY_MANAGE, pharmacy), validate({ params: v.itemParams, body: v.updateItemSchema }), async (req, res) => {
  const item = await service.updateItem(req.org, req.auth.userId, req.params.itemId, req.body);
  await recordAudit(req, { action: 'inventory.item.update', resourceType: 'inventory_item', resourceId: item.id, organization: req.org._id, metadata: { fields: Object.keys(req.body) } });
  res.json({ data: item });
});

orgInventoryRouter.post('/:itemId/stock', orgAccess(P.PHARMACY_INVENTORY_MANAGE, pharmacy), validate({ params: v.itemParams, body: v.adjustStockSchema }), async (req, res) => {
  const item = await service.adjustStock(req.org, req.auth.userId, req.params.itemId, req.body);
  await recordAudit(req, { action: 'inventory.stock.adjust', resourceType: 'inventory_item', resourceId: item.id, organization: req.org._id, metadata: { type: req.body.type, change: req.body.change, quantityAfter: item.quantity } });
  res.json({ data: item });
});

orgInventoryRouter.get('/:itemId/movements', orgAccess(P.PHARMACY_INVENTORY_VIEW, pharmacy), validate({ params: v.itemParams, query: v.movementsQuery }), async (req, res) => {
  const { items, meta } = await service.listMovements(req.org._id, req.params.itemId, req.query);
  res.json({ data: items, meta });
});
