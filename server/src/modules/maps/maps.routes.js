/**
 * Public, no login (the emergency page uses these):
 *   GET /api/maps                    which provider is configured (for attribution and labels)
 *   GET /api/maps/geocode?q=         find a place in Nepal by name, address or landmark
 *   GET /api/maps/directions         driving route between two points (from=lat,lng&to=lat,lng)
 *   GET /api/maps/travel-times       driving times from one point to up to 10 places
 *   GET /api/hospitals/nearby        (directory.routes.js) hospitals near a point
 * Every call that reaches the provider is rate-limited per client.
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../common/middleware/validate.js';
import { externalApiLimiter } from '../../common/middleware/rateLimit.js';
import { latitude, longitude } from '../../common/validation.js';
import * as maps from './maps.service.js';
import { findNearbyHospitals } from './nearbyHospitals.service.js';

const POINT_HINT = 'Use "latitude,longitude", for example 27.7172,85.3240';
const AREA_HINT = 'Routes are only available for places in or near Nepal';

function parsePoint(value) {
  const m = /^\s*(-?\d{1,3}(?:\.\d{1,8})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,8})?)\s*$/.exec(value);
  if (!m) return null;
  const point = { lat: Number(m[1]), lng: Number(m[2]) };
  return Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180 ? point : null;
}

const pointParam = z
  .string()
  .max(40)
  .transform((v, ctx) => {
    const p = parsePoint(v);
    if (!p) ctx.addIssue({ code: 'custom', message: POINT_HINT });
    else if (!maps.inServiceArea(p)) ctx.addIssue({ code: 'custom', message: AREA_HINT });
    return p ?? z.NEVER;
  });

const pointListParam = z
  .string()
  .max(10 * 40)
  .transform((v, ctx) => {
    const parts = v.split(';').filter((s) => s.trim());
    if (!parts.length || parts.length > 10) {
      ctx.addIssue({ code: 'custom', message: 'Send between 1 and 10 places, separated by ";"' });
      return z.NEVER;
    }
    const points = parts.map(parsePoint);
    if (points.some((p) => !p)) ctx.addIssue({ code: 'custom', message: POINT_HINT });
    else if (!points.every(maps.inServiceArea)) ctx.addIssue({ code: 'custom', message: AREA_HINT });
    return points;
  });

export const mapsRouter = Router();

mapsRouter.get('/', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ data: maps.providerInfo() });
});

mapsRouter.get('/geocode', externalApiLimiter, validate({ query: z.object({ q: z.string().trim().min(3, 'Type at least 3 characters').max(120) }) }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await maps.geocode(req.query.q), meta: { provider: maps.providerInfo() } });
});

mapsRouter.get('/directions', externalApiLimiter, validate({ query: z.object({ from: pointParam, to: pointParam }) }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await maps.directions(req.query.from, req.query.to) });
});

mapsRouter.get('/travel-times', externalApiLimiter, validate({ query: z.object({ from: pointParam, to: pointListParam }) }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await maps.travelTimes(req.query.from, req.query.to) });
});

/** Query for GET /api/hospitals/nearby (and the older /api/emergency/hospitals/nearby). */
export const nearbyQuery = z.object({
  lat: latitude,
  lng: longitude,
  radiusKm: z.coerce.number().min(1).max(200).default(25),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  emergencyOnly: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});

export const nearbyHospitalsHandler = [
  externalApiLimiter,
  validate({ query: nearbyQuery }),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { items, meta } = await findNearbyHospitals(req.query);
    res.json({ data: items, meta });
  },
];
