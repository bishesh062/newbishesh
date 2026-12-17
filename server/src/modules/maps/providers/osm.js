/**
 * OpenStreetMap-based provider (no API key):
 *   - Nominatim for place search (geocoding),
 *   - Overpass for hospitals mapped near a point,
 *   - OSRM for driving routes and travel times.
 *
 * The public servers are run by volunteers: requests are spaced about a second apart, results are
 * cached, and the deployment must set OSM_USER_AGENT to identify itself. For production, use your
 * own Overpass/OSRM/Nominatim servers or a commercial provider (see docs/maps.md).
 */
import { createThrottle } from '../throttle.js';
import { cleanPhone, fetchJson, ProviderError, safeUrl } from './common.js';

function osmAddress(t) {
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const parts = [street, t['addr:suburb'] ?? t['addr:neighbourhood'], t['addr:city'] ?? t['addr:town'] ?? t['addr:village'] ?? t['addr:place'], t['addr:district']];
  const out = [...new Set(parts.filter(Boolean))].join(', ');
  return out || null;
}

export function parseOverpassHospitals(json) {
  const items = [];
  for (const el of json?.elements ?? []) {
    const t = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    const name = t['name:en'] || t.name || t.official_name || null;
    items.push({
      providerId: `${el.type}/${el.id}`,
      name,
      localName: t.name && name !== t.name ? t.name : null,
      location: { lat, lng },
      address: osmAddress(t),
      phone: cleanPhone(t['contact:phone'] ?? t.phone ?? t['contact:mobile'] ?? t['phone:mobile']),
      website: safeUrl(t.website ?? t['contact:website'] ?? t.url),
      emergencyTag: t.emergency === 'yes' ? 'yes' : t.emergency === 'no' ? 'no' : null,
      lastEditedAt: el.timestamp ?? null,
      sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    });
  }
  return items;
}

export function createOsmProvider({ config, fetchImpl = globalThis.fetch }) {
  const headers = { 'User-Agent': config.OSM_USER_AGENT, 'Accept-Language': 'en' };
  const timeout = config.MAPS_TIMEOUT_MS;
  const nominatim = createThrottle({ minIntervalMs: 1100 });
  const overpass = createThrottle({ minIntervalMs: 1000, maxQueue: 10 });
  const osrm = createThrottle({ minIntervalMs: 1000 });
  const base = (url) => url.replace(/\/+$/, '');

  return {
    name: 'osm',
    label: 'OpenStreetMap',
    attribution: { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
    canPlotOnMap: true,
    travelNote: 'Estimated driving time from OpenStreetMap routing (OSRM). It does not include live traffic.',

    async geocode(query) {
      const url = `${base(config.NOMINATIM_URL)}/search?format=jsonv2&limit=5&countrycodes=np&q=${encodeURIComponent(query)}`;
      const rows = await nominatim(() => fetchJson(fetchImpl, url, { headers }, timeout));
      if (!Array.isArray(rows)) throw new ProviderError('Unexpected Nominatim response');
      return rows
        .map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon), kind: r.type ?? null }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
    },

    async nearbyHospitals({ lat, lng, radiusMeters }) {
      const around = `(around:${Math.round(radiusMeters)},${lat},${lng})`;
      const query = `[out:json][timeout:20];(nwr["amenity"="hospital"]${around};nwr["healthcare"="hospital"]${around};);out center meta;`;
      const json = await overpass(() =>
        fetchJson(fetchImpl, base(config.OVERPASS_URL), { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` }, timeout),
      );
      // Overpass reports a timeout or memory error as "200 OK" with a remark and missing elements:
      // that is a failure, never "no hospitals here".
      if (typeof json?.remark === 'string' && /error/i.test(json.remark)) throw new ProviderError(`Overpass: ${json.remark.slice(0, 120)}`, { transient: true });
      if (!Array.isArray(json?.elements)) throw new ProviderError('Unexpected Overpass response', { transient: true });
      return parseOverpassHospitals(json);
    },

    async travelTimes(origin, destinations) {
      const coords = [origin, ...destinations].map((p) => `${p.lng},${p.lat}`).join(';');
      const url = `${base(config.OSRM_URL)}/table/v1/driving/${coords}?sources=0&annotations=duration,distance`;
      const json = await osrm(() => fetchJson(fetchImpl, url, { headers }, timeout));
      if (json?.code !== 'Ok') throw new ProviderError(`OSRM table: ${json?.code ?? 'no code'}`);
      return destinations.map((_, i) => {
        const duration = json.durations?.[0]?.[i + 1];
        const distance = json.distances?.[0]?.[i + 1];
        return typeof duration === 'number' ? { durationSeconds: Math.round(duration), distanceMeters: typeof distance === 'number' ? Math.round(distance) : null } : null;
      });
    },

    async route(origin, destination) {
      const url = `${base(config.OSRM_URL)}/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=simplified&geometries=geojson`;
      const json = await osrm(() => fetchJson(fetchImpl, url, { headers }, timeout));
      const r = json?.routes?.[0];
      if (json?.code !== 'Ok' || !r) throw new ProviderError(`OSRM route: ${json?.code ?? 'no route'}`);
      const coords = Array.isArray(r.geometry?.coordinates) ? r.geometry.coordinates : [];
      return {
        durationSeconds: Math.round(r.duration),
        distanceMeters: Math.round(r.distance),
        // [lat, lng] pairs for drawing the route on the map (GeoJSON is [lng, lat]).
        path: coords.filter((c) => Array.isArray(c) && c.length >= 2).map(([x, y]) => [Number(y.toFixed(5)), Number(x.toFixed(5))]),
      };
    },

    navigationUrl(origin, destination) {
      return origin
        ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${origin.lat},${origin.lng};${destination.lat},${destination.lng}`
        : `https://www.openstreetmap.org/?mlat=${destination.lat}&mlon=${destination.lng}#map=17/${destination.lat}/${destination.lng}`;
    },
  };
}
