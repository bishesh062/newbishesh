/**
 * Public, no login:
 *   /api/hospitals, /api/hospitals/nearby, /api/hospitals/:id
 *   /api/pharmacies, /api/pharmacies/:id, /api/pharmacies/:id/stock
 * Only organisations verified by the platform team are listed.
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/middleware/validate.js';
import { objectId, paginationQuery } from '../../common/validation.js';
import { PROVINCE_NAMES } from '../../common/nepal.js';
import * as service from './directory.service.js';
import { publicStockForPharmacy } from '../inventory/inventory.service.js';
import { nearbyHospitalsHandler } from '../maps/maps.routes.js';

const flag = z.enum(['true', 'false']).optional().transform((v) => v === 'true');

const baseSearch = paginationQuery
  .extend({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    q: z.string().trim().max(100).optional(),
    province: z.enum(PROVINCE_NAMES).optional(),
    district: z.string().trim().max(60).optional(),
    open24x7: flag,
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().min(1).max(200).default(25),
  });

const locationPair = (v) => (v.lat == null) === (v.lng == null);
const pairMessage = { message: 'Send both lat and lng, or neither', path: ['lat'] };

const hospitalSearch = baseSearch.extend({ service: z.string().trim().max(100).optional(), emergency: flag }).refine(locationPair, pairMessage);
const pharmacySearch = baseSearch.extend({ homeDelivery: flag }).refine(locationPair, pairMessage);
const idParams = z.object({ id: objectId });

export const hospitalsRouter = Router();

hospitalsRouter.get('/', validate({ query: hospitalSearch }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const { items, meta } = await service.searchOrganizations('hospital', req.query);
  res.json({ data: items, meta });
});

// Verified platform hospitals plus hospitals on the map provider, nearest first (before /:id).
hospitalsRouter.get('/nearby', ...nearbyHospitalsHandler);

hospitalsRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: await service.getHospital(req.params.id) });
});

export const pharmaciesRouter = Router();

pharmaciesRouter.get('/', validate({ query: pharmacySearch }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  const { items, meta } = await service.searchOrganizations('pharmacy', req.query);
  res.json({ data: items, meta });
});

pharmaciesRouter.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: await service.getPharmacy(req.params.id) });
});

pharmaciesRouter.get(
  '/:id/stock',
  validate({ params: idParams, query: paginationQuery.extend({ q: z.string().trim().max(100).optional(), otc: flag, item: objectId.optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }) }),
  async (req, res) => {
    await service.getPharmacy(req.params.id); // 404 unless verified
    res.set('Cache-Control', 'no-store');
    const { items, meta } = await publicStockForPharmacy(req.params.id, { ...req.query, otcOnly: req.query.otc });
    res.json({ data: items, meta });
  },
);
