/**
 * Hospitals near a point, for the emergency page and the hospital directory:
 *   - hospitals verified by the platform team (our own data), and
 *   - hospitals the map provider knows about (OpenStreetMap or Google), clearly labelled as such
 *     and never shown as verified.
 * Distances here are straight-line distances; driving times come from the routing service
 * (maps.travelTimes). Being on a map says nothing about beds, staff or whether a hospital can
 * treat someone right now, and nothing here claims it does.
 */
import { Organization } from '../organizations/organization.model.js';
import { logger } from '../../config/logger.js';
import * as maps from './maps.service.js';
import { safeUrl } from './providers/common.js';

/** Provider search radius is capped: wider searches are slow and heavy on the provider. */
export const PROVIDER_MAX_RADIUS_KM = 50;
const EARTH_RADIUS_M = 6_371_008.8;

export function haversineMeters(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Words that say nothing about which hospital a name refers to.
const NAME_STOPWORDS = new Set(['hospital', 'hospitals', 'the', 'and', 'of', 'pvt', 'private', 'ltd', 'limited', 'p', 'l', 'co', 'inc']);

export function nameTokens(name) {
  if (!name) return new Set();
  const words = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // Latin accents only; Devanagari vowel signs are part of the word
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w && !NAME_STOPWORDS.has(w));
  return new Set(words);
}

/** Same hospital by name: one name's words contain the other's, or most words are shared. */
export function similarNames(a, b) {
  const x = nameTokens(a);
  const y = nameTokens(b);
  if (!x.size || !y.size) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared === Math.min(x.size, y.size) || shared / new Set([...x, ...y]).size >= 0.6;
}

/** A provider place that is really one of our platform hospitals (mapped twice). */
export function isSamePlace(platform, place) {
  const d = haversineMeters(platform.location, place.location);
  if (d <= 50) return true;
  return d <= 300 && [place.name, place.localName].some((n) => similarNames(platform.name, n));
}

function formatAddress(a = {}) {
  const municipality = a.municipality ? `${a.municipality}${a.ward ? `-${a.ward}` : ''}` : null;
  const parts = [a.line1, a.locality, municipality, a.district].filter(Boolean);
  return [...new Set(parts)].join(', ') || null;
}

async function platformHospitals({ lat, lng, radiusKm }) {
  const rows = await Organization.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceMeters',
        maxDistance: radiusKm * 1000,
        query: { type: 'hospital', verificationStatus: 'verified' },
        spherical: true,
      },
    },
    { $limit: 100 },
    { $lookup: { from: 'hospitaldetails', localField: '_id', foreignField: 'organization', as: 'details' } },
    { $set: { details: { $first: '$details' } } },
  ]);
  return rows.map((o) => {
    const location = { lat: o.location.coordinates[1], lng: o.location.coordinates[0] };
    const em = o.details?.emergency ?? {};
    return {
      id: `platform:${o._id}`,
      source: 'platform',
      verified: true,
      organizationId: String(o._id),
      name: o.name,
      localName: null,
      address: formatAddress(o.address),
      location,
      distanceMeters: Math.round(o.distanceMeters),
      phone: em.phone || o.contact?.emergencyPhone || o.contact?.phone || null,
      website: safeUrl(o.contact?.website),
      emergency: { status: em.available ? 'available' : 'not_listed', is24x7: Boolean(em.available && em.is24x7), notes: em.notes ?? null, lastConfirmedAt: em.lastConfirmedAt ?? null },
      open24x7: Boolean(o.is24x7),
      verifiedAt: o.verifiedAt ?? null,
      lastEditedAt: null,
      sourceUrl: null,
      canPlotOnMap: true,
      temporarilyClosed: false,
      isDemoData: Boolean(o.isSeedData),
    };
  });
}

function fromProvider(place, origin, info) {
  const emergencyStatus = place.emergencyTag === 'yes' ? 'listed' : place.emergencyTag === 'no' ? 'listed_none' : 'unknown';
  return {
    id: `${info.name}:${place.providerId}`,
    source: info.name,
    verified: false,
    organizationId: null,
    name: place.name,
    localName: place.localName ?? null,
    address: place.address ?? null,
    location: place.location,
    distanceMeters: Math.round(haversineMeters(origin, place.location)),
    phone: place.phone ?? null,
    website: place.website ?? null,
    emergency: { status: emergencyStatus, is24x7: false, notes: null, lastConfirmedAt: null },
    open24x7: false,
    verifiedAt: null,
    lastEditedAt: place.lastEditedAt ?? null,
    sourceUrl: place.sourceUrl ?? null,
    canPlotOnMap: info.canPlotOnMap,
    temporarilyClosed: Boolean(place.temporarilyClosed),
    isDemoData: false,
  };
}

const keepForEmergency = (h) => h.emergency.status === 'available' || h.emergency.status === 'listed';

async function providerPlaces(origin, radiusKm) {
  if (!maps.mapsEnabled()) return { status: 'disabled', places: [] };
  if (!maps.inServiceArea(origin)) return { status: 'out_of_area', places: [] };
  try {
    // The provider is searched around a rounded point (privacy, caching): widen the radius slightly
    // so nothing within it of the exact point is missed; results are filtered exactly afterwards.
    return { status: 'ok', places: await maps.providerHospitals({ ...origin, radiusKm: radiusKm + 0.2 }) };
  } catch (err) {
    logger.info({ code: err.code }, 'nearby hospitals: provider results unavailable');
    return { status: err.code === 'MAPS_DISABLED' ? 'disabled' : 'unavailable', places: [] };
  }
}

/**
 * Nearest first. Returns { items, meta }. Each source fails on its own: if the map provider is
 * down the platform's hospitals are still returned, and the other way round (meta says which).
 */
export async function findNearbyHospitals({ lat, lng, radiusKm = 25, limit = 20, emergencyOnly = false }) {
  const origin = { lat, lng };
  const providerRadiusKm = Math.min(radiusKm, PROVIDER_MAX_RADIUS_KM);
  const [platformResult, provider] = await Promise.all([
    platformHospitals({ lat, lng, radiusKm }).then(
      (items) => ({ status: 'ok', items }),
      (err) => {
        logger.error({ err }, 'nearby hospitals: platform query failed');
        return { status: 'unavailable', items: [] };
      },
    ),
    providerPlaces(origin, providerRadiusKm),
  ]);
  const platform = platformResult.items;

  const info = maps.providerInfo(provider.status);
  const fromMap = provider.places
    .filter((p) => p.name)
    .map((p) => fromProvider(p, origin, info))
    .filter((p) => p.distanceMeters <= providerRadiusKm * 1000)
    .filter((p) => !platform.some((h) => isSamePlace(h, p)));

  let items = [...platform, ...fromMap];
  if (emergencyOnly) items = items.filter(keepForEmergency);
  items.sort((a, b) => a.distanceMeters - b.distanceMeters || Number(b.verified) - Number(a.verified));
  items = items.slice(0, limit).map((h) => ({ ...h, directionsUrl: maps.navigationUrl(origin, h.location) }));

  return {
    items,
    meta: {
      radiusKm,
      providerRadiusKm: info.status === 'ok' ? providerRadiusKm : null,
      distance: 'straight_line',
      emergencyOnly,
      platform: { status: platformResult.status },
      provider: info,
      counts: { platform: items.filter((h) => h.source === 'platform').length, provider: items.filter((h) => h.source !== 'platform').length },
    },
  };
}
