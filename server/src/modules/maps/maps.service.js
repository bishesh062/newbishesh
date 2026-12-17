/**
 * Maps and places behind one interface, whichever provider is configured (MAPS_PROVIDER):
 * osm (OpenStreetMap services, no key), google (server-side key) or none.
 *
 * - The browser never talks to the provider and never sees a key: requests go through the API.
 * - Locations are rounded before they leave the server (about 100 m for hospital searches) and
 *   are not stored or logged.
 * - Results are cached briefly; upstream failures become a clear "unavailable" error, and callers
 *   that can do without the provider (nearby hospitals) fall back to the platform's own data.
 */
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { errors } from '../../common/errors.js';
import { TtlCache } from './ttlCache.js';
import { UpstreamBusyError } from './throttle.js';
import { createCooldown } from './cooldown.js';
import { createOsmProvider } from './providers/osm.js';
import { createGoogleProvider } from './providers/google.js';

const HOUR = 3_600_000;
export const COOLDOWN_MS = 30_000;
const cache = new TtlCache({ max: 1000 });
const cooldown = createCooldown(COOLDOWN_MS);
let provider = null;
let disabledReason = null;

/** Picks the provider from configuration. Called at start-up (and by tests with a fake fetch). */
export function configureMaps(config = env, { fetchImpl } = {}) {
  cache.clear();
  cooldown.clear();
  provider = null;
  disabledReason = null;
  if (config.MAPS_PROVIDER === 'osm') provider = createOsmProvider({ config, fetchImpl });
  else if (config.MAPS_PROVIDER === 'google') {
    if (config.GOOGLE_MAPS_SERVER_API_KEY) provider = createGoogleProvider({ config, fetchImpl });
    else disabledReason = 'MAPS_PROVIDER is google but GOOGLE_MAPS_SERVER_API_KEY is not set';
  } else disabledReason = 'MAPS_PROVIDER is none';
  if (disabledReason && config.MAPS_PROVIDER !== 'none') logger.warn(`Map search is off: ${disabledReason}`);
}
configureMaps();

/** Tests: use a fake provider object (or null to turn maps off). */
export function setMapsProviderForTests(fake) {
  cache.clear();
  cooldown.clear();
  provider = fake;
  disabledReason = fake ? null : 'turned off in a test';
}

export function providerInfo(status = provider ? 'ok' : 'disabled') {
  if (!provider) return { name: 'none', label: null, attribution: null, canPlotOnMap: false, status: 'disabled' };
  return { name: provider.name, label: provider.label, attribution: provider.attribution, canPlotOnMap: provider.canPlotOnMap, status };
}

export const mapsEnabled = () => Boolean(provider);

/** Nepal plus a margin for border areas. Map searches and routes outside it are not offered. */
export const SERVICE_AREA = { minLat: 26.0, maxLat: 30.8, minLng: 79.7, maxLng: 88.5 };
export const inServiceArea = ({ lat, lng }) => lat >= SERVICE_AREA.minLat && lat <= SERVICE_AREA.maxLat && lng >= SERVICE_AREA.minLng && lng <= SERVICE_AREA.maxLng;

function requireProvider() {
  if (!provider) throw errors.serviceUnavailable('Map search is not available on this server. You can still choose your location on the map.', 'MAPS_DISABLED');
  return provider;
}

function unavailable(err, what) {
  if (err instanceof UpstreamBusyError) {
    logger.info({ provider: provider?.name, reason: err.message }, `maps: ${what} skipped`);
    return errors.serviceUnavailable('The map service is busy. Please try again in a moment.', 'MAPS_BUSY');
  }
  logger.warn({ provider: provider?.name, reason: err.message }, `maps: ${what} failed`);
  return errors.serviceUnavailable('The map service did not respond. Please try again, or choose your location on the map.', 'MAPS_UNAVAILABLE');
}

/**
 * Serves from the cache, else calls the provider unless that service (`service`: one upstream,
 * e.g. hospital search or routing) is cooling down after a failure on its side.
 */
async function cached(service, key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (cooldown.active(service)) throw new UpstreamBusyError('cooling down after a failure');
  try {
    const value = await load();
    cache.set(key, value, ttlMs);
    return value;
  } catch (err) {
    if (err.transient) cooldown.trip(service);
    throw err;
  }
}

const round = (n, digits) => Number(n.toFixed(digits));

export async function geocode(query) {
  const p = requireProvider();
  const q = query.trim().replace(/\s+/g, ' ');
  try {
    return await cached('places', `geo:${p.name}:${q.toLowerCase()}`, 24 * HOUR, () => p.geocode(q));
  } catch (err) {
    throw unavailable(err, 'place search');
  }
}

/** Hospitals the provider knows near a point (raw, uncombined). Throws when unavailable. */
export async function providerHospitals({ lat, lng, radiusKm }) {
  const p = requireProvider();
  const center = { lat: round(lat, 3), lng: round(lng, 3) };
  try {
    return await cached('hospitals', `near:${p.name}:${center.lat},${center.lng}:${radiusKm}`, HOUR / 4, () => p.nearbyHospitals({ ...center, radiusMeters: radiusKm * 1000 }));
  } catch (err) {
    throw unavailable(err, 'hospital search');
  }
}

export async function travelTimes(origin, destinations) {
  const p = requireProvider();
  const from = { lat: round(origin.lat, 4), lng: round(origin.lng, 4) };
  const key = `tt:${p.name}:${from.lat},${from.lng}:${destinations.map((d) => `${round(d.lat, 5)},${round(d.lng, 5)}`).join(';')}`;
  try {
    const items = await cached('routing', key, HOUR / 6, () => p.travelTimes(from, destinations));
    return { provider: providerInfo('ok'), mode: 'driving', note: p.travelNote, items };
  } catch (err) {
    throw unavailable(err, 'travel times');
  }
}

export async function directions(origin, destination) {
  const p = requireProvider();
  const from = { lat: round(origin.lat, 4), lng: round(origin.lng, 4) };
  try {
    const route = await cached('routing', `route:${p.name}:${from.lat},${from.lng}:${destination.lat},${destination.lng}`, HOUR / 6, () => p.route(from, destination));
    return { provider: providerInfo('ok'), mode: 'driving', note: p.travelNote, ...route, navigationUrl: p.navigationUrl(origin, destination) };
  } catch (err) {
    throw unavailable(err, 'directions');
  }
}

/** A link that opens navigation in the provider's own maps (a plain link, no key involved). */
export function navigationUrl(origin, destination) {
  if (provider) return provider.navigationUrl(origin, destination);
  const o = origin ? `&origin=${origin.lat},${origin.lng}` : '';
  return `https://www.google.com/maps/dir/?api=1${o}&destination=${destination.lat},${destination.lng}&travelmode=driving`;
}

export { disabledReason as mapsDisabledReason };
