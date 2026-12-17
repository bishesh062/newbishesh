/**
 * Google Maps Platform provider (server-side key; never sent to the browser):
 *   - Places API (New) Text Search for place search,
 *   - Places API (New) Nearby Search for hospitals,
 *   - Routes API (computeRouteMatrix / computeRoutes) for travel times.
 *
 * Built from Google's published request formats. It has not been run against the live API in this
 * project (no key was available) — see docs/CHECKLIST.md. Google's terms do not allow Places
 * results on a non-Google map, so they are listed, not plotted (`canPlotOnMap: false`).
 */
import { cleanPhone, fetchJson, ProviderError, safeUrl } from './common.js';

const PLACES = 'https://places.googleapis.com/v1';
const ROUTES = 'https://routes.googleapis.com';
// Roughly Nepal's extent, to keep place search inside the country.
const NEPAL_BOX = { low: { latitude: 26.3, longitude: 80.0 }, high: { latitude: 30.5, longitude: 88.3 } };
const latLng = (p) => ({ latitude: p.lat, longitude: p.lng });
const seconds = (d) => (typeof d === 'string' ? Math.round(Number.parseFloat(d)) : null);

export function parseGooglePlaces(json) {
  return (json?.places ?? [])
    .filter((p) => p.location && p.businessStatus !== 'CLOSED_PERMANENTLY')
    .map((p) => ({
      providerId: p.id,
      name: p.displayName?.text ?? null,
      localName: null,
      location: { lat: p.location.latitude, lng: p.location.longitude },
      address: p.formattedAddress ?? null,
      phone: cleanPhone(p.nationalPhoneNumber ?? p.internationalPhoneNumber),
      website: safeUrl(p.websiteUri),
      emergencyTag: null,
      temporarilyClosed: p.businessStatus === 'CLOSED_TEMPORARILY',
      lastEditedAt: null,
      sourceUrl: safeUrl(p.googleMapsUri),
    }));
}

export function createGoogleProvider({ config, fetchImpl = globalThis.fetch }) {
  const timeout = config.MAPS_TIMEOUT_MS;
  const post = (url, body, fieldMask) =>
    fetchJson(
      fetchImpl,
      url,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.GOOGLE_MAPS_SERVER_API_KEY, 'X-Goog-FieldMask': fieldMask }, body: JSON.stringify(body) },
      timeout,
    );

  return {
    name: 'google',
    label: 'Google Maps',
    attribution: { text: 'Powered by Google', url: 'https://maps.google.com' },
    canPlotOnMap: false,
    travelNote: 'Estimated driving time from Google, including current traffic where Google has it.',

    async geocode(query) {
      const json = await post(`${PLACES}/places:searchText`, { textQuery: query, regionCode: 'NP', pageSize: 5, locationRestriction: { rectangle: NEPAL_BOX } }, 'places.displayName,places.formattedAddress,places.location,places.primaryType');
      return (json?.places ?? [])
        .filter((p) => p.location)
        .map((p) => ({ label: [p.displayName?.text, p.formattedAddress].filter(Boolean).join(', '), lat: p.location.latitude, lng: p.location.longitude, kind: p.primaryType ?? null }));
    },

    async nearbyHospitals({ lat, lng, radiusMeters }) {
      const json = await post(
        `${PLACES}/places:searchNearby`,
        { includedTypes: ['hospital'], maxResultCount: 20, rankPreference: 'DISTANCE', locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: Math.min(radiusMeters, 50_000) } } },
        'places.id,places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.businessStatus',
      );
      return parseGooglePlaces(json);
    },

    async travelTimes(origin, destinations) {
      const json = await post(
        `${ROUTES}/distanceMatrix/v2:computeRouteMatrix`,
        { origins: [{ waypoint: { location: { latLng: latLng(origin) } } }], destinations: destinations.map((d) => ({ waypoint: { location: { latLng: latLng(d) } } })), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE' },
        'originIndex,destinationIndex,duration,distanceMeters,condition',
      );
      if (!Array.isArray(json)) throw new ProviderError('Unexpected route matrix response');
      const out = destinations.map(() => null);
      for (const el of json) {
        if (el.condition === 'ROUTE_EXISTS' && typeof el.destinationIndex === 'number') {
          out[el.destinationIndex] = { durationSeconds: seconds(el.duration), distanceMeters: el.distanceMeters ?? null };
        }
      }
      return out;
    },

    async route(origin, destination) {
      const json = await post(`${ROUTES}/directions/v2:computeRoutes`, { origin: { location: { latLng: latLng(origin) } }, destination: { location: { latLng: latLng(destination) } }, travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE' }, 'routes.duration,routes.distanceMeters');
      const r = json?.routes?.[0];
      if (!r) throw new ProviderError('Google found no route');
      // No route line: Google's terms do not allow drawing its routes on a non-Google map.
      return { durationSeconds: seconds(r.duration), distanceMeters: r.distanceMeters ?? null, path: null };
    },

    navigationUrl(origin, destination) {
      const o = origin ? `&origin=${origin.lat},${origin.lng}` : '';
      return `https://www.google.com/maps/dir/?api=1${o}&destination=${destination.lat},${destination.lng}&travelmode=driving`;
    },
  };
}
