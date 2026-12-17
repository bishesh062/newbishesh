/**
 * Map providers with a fake fetch: request building and response parsing for OpenStreetMap
 * (Nominatim, Overpass, OSRM) and Google (Places API New, Routes API), plus the helpers.
 * Nothing here talks to a real service.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOsmProvider, parseOverpassHospitals } from '../../src/modules/maps/providers/osm.js';
import { createGoogleProvider, parseGooglePlaces } from '../../src/modules/maps/providers/google.js';
import { cleanPhone, fetchJson, ProviderError, safeUrl } from '../../src/modules/maps/providers/common.js';
import { TtlCache } from '../../src/modules/maps/ttlCache.js';
import { createThrottle, UpstreamBusyError } from '../../src/modules/maps/throttle.js';
import { createCooldown } from '../../src/modules/maps/cooldown.js';
import { haversineMeters, isSamePlace, similarNames } from '../../src/modules/maps/nearbyHospitals.service.js';

const config = {
  OSM_USER_AGENT: 'TestAgent/1.0',
  NOMINATIM_URL: 'https://nominatim.test/',
  OVERPASS_URL: 'https://overpass.test/api/interpreter',
  OSRM_URL: 'https://osrm.test',
  MAPS_TIMEOUT_MS: 2000,
  GOOGLE_MAPS_SERVER_API_KEY: 'test-key',
};

/** A fetch that records calls and answers from a queue of { status, body } replies. */
function fakeFetch(...replies) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = replies.shift() ?? { status: 500, body: {} };
    if (r.throw) throw r.throw;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => (r.raw !== undefined ? JSON.parse(r.raw) : r.body) };
  };
  fn.calls = calls;
  return fn;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('provider helpers', () => {
  it('keeps only http(s) links with a real host name', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,hi')).toBeNull();
    expect(safeUrl('http://localhost:3000')).toBeNull();
    expect(safeUrl('hospital.example.org')).toBe('https://hospital.example.org/');
    expect(safeUrl('http://a.example.org; https://b.example.org')).toBe('http://a.example.org/');
    expect(safeUrl(42)).toBeNull();
  });

  it('takes the first plausible phone number from a tag', () => {
    expect(cleanPhone('01-4412303; 9851000000')).toBe('01-4412303');
    expect(cleanPhone('+977 1 4412303')).toBe('+977 1 4412303');
    expect(cleanPhone('call <b>102</b>')).toBeNull();
    expect(cleanPhone('tel: 9851000000 ext')).toBe('9851000000');
  });

  it('turns network errors, bad statuses, invalid JSON and timeouts into ProviderError', async () => {
    // "transient" = the service failed on its side, which pauses calls to it for a while.
    await expect(fetchJson(fakeFetch({ status: 502, body: {} }), 'https://x.test/a', {}, 1000)).rejects.toMatchObject({ name: 'ProviderError', status: 502, transient: true });
    await expect(fetchJson(fakeFetch({ status: 429, body: {} }), 'https://x.test/a', {}, 1000)).rejects.toMatchObject({ transient: true });
    await expect(fetchJson(fakeFetch({ status: 400, body: {} }), 'https://x.test/a', {}, 1000)).rejects.toMatchObject({ status: 400, transient: false });
    // An HTML error page sent with "200 OK" (as Overpass does for some server faults).
    await expect(fetchJson(fakeFetch({ status: 200, raw: '<html>OSM3S Response</html>' }), 'https://x.test/a', {}, 1000)).rejects.toMatchObject({ message: 'x.test returned invalid JSON', transient: true });
    await expect(fetchJson(fakeFetch({ throw: new Error('ECONNREFUSED') }), 'https://x.test/a', {}, 1000)).rejects.toThrow(ProviderError);
    const slow = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    await expect(fetchJson(slow, 'https://x.test/a', {}, 20)).rejects.toMatchObject({ message: 'x.test: timed out', transient: true });
  });

  it('cools a service down for a fixed time after it fails', () => {
    let now = 1_000;
    const cooldown = createCooldown(30_000, () => now);
    expect(cooldown.active('hospitals')).toBe(false);
    cooldown.trip('hospitals');
    expect(cooldown.active('hospitals')).toBe(true);
    expect(cooldown.active('routing')).toBe(false); // each service on its own
    now += 29_999;
    expect(cooldown.active('hospitals')).toBe(true);
    now += 1;
    expect(cooldown.active('hospitals')).toBe(false);
  });

  it('caches with expiry and evicts the least recently used entry', () => {
    vi.useFakeTimers();
    const cache = new TtlCache({ max: 2 });
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    expect(cache.get('a')).toBe(1); // a is now the most recently used
    cache.set('c', 3, 1000);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    vi.advanceTimersByTime(1001);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBeUndefined();
  });

  it('spaces upstream calls and refuses work when too many are waiting', async () => {
    const throttle = createThrottle({ minIntervalMs: 40, maxQueue: 2 });
    const starts = [];
    const task = () => {
      starts.push(Date.now());
      return 'done';
    };
    const a = throttle(task);
    const b = throttle(task);
    await expect(throttle(task)).rejects.toThrow(UpstreamBusyError);
    expect(await Promise.all([a, b])).toEqual(['done', 'done']);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(35);
  });
});

describe('OpenStreetMap provider', () => {
  it('searches places in Nepal with Nominatim and identifies itself', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: [{ display_name: 'Bir Hospital, Kathmandu', lat: '27.7046', lon: '85.3135', type: 'hospital' }, { display_name: 'broken', lat: 'x', lon: '1' }] });
    const osm = createOsmProvider({ config, fetchImpl });
    expect(await osm.geocode('bir hospital & co')).toEqual([{ label: 'Bir Hospital, Kathmandu', lat: 27.7046, lng: 85.3135, kind: 'hospital' }]);
    const { url, init } = fetchImpl.calls[0];
    expect(url).toBe('https://nominatim.test/search?format=jsonv2&limit=5&countrycodes=np&q=bir%20hospital%20%26%20co');
    expect(init.headers['User-Agent']).toBe('TestAgent/1.0');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('asks Overpass for hospitals around a point and cleans the tags', async () => {
    const body = {
      elements: [
        { type: 'node', id: 1, lat: 27.7, lon: 85.3, timestamp: '2025-05-01T00:00:00Z', tags: { amenity: 'hospital', name: 'वीर अस्पताल', 'name:en': 'Bir Hospital', phone: '01-4221119; 01-4221988', website: 'javascript:alert(1)', emergency: 'yes', 'addr:street': 'Kantipath', 'addr:city': 'Kathmandu' } },
        { type: 'way', id: 2, center: { lat: 27.71, lon: 85.31 }, tags: { healthcare: 'hospital', name: 'Way Hospital', 'contact:website': 'way.example.org', emergency: 'no' } },
        { type: 'relation', id: 3, tags: { amenity: 'hospital', name: 'No location' } },
      ],
    };
    const fetchImpl = fakeFetch({ status: 200, body });
    const osm = createOsmProvider({ config, fetchImpl });
    const items = await osm.nearbyHospitals({ lat: 27.7, lng: 85.32, radiusMeters: 5000.4 });
    const { url, init } = fetchImpl.calls[0];
    expect(url).toBe('https://overpass.test/api/interpreter');
    expect(init.method).toBe('POST');
    const query = decodeURIComponent(init.body.replace(/^data=/, ''));
    expect(query).toContain('nwr["amenity"="hospital"](around:5000,27.7,85.32)');
    expect(query).toContain('nwr["healthcare"="hospital"](around:5000,27.7,85.32)');
    expect(query).toContain('out center meta');

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      providerId: 'node/1',
      name: 'Bir Hospital',
      localName: 'वीर अस्पताल',
      location: { lat: 27.7, lng: 85.3 },
      address: 'Kantipath, Kathmandu',
      phone: '01-4221119',
      website: null,
      emergencyTag: 'yes',
      lastEditedAt: '2025-05-01T00:00:00Z',
      sourceUrl: 'https://www.openstreetmap.org/node/1',
    });
    expect(items[1]).toMatchObject({ providerId: 'way/2', location: { lat: 27.71, lng: 85.31 }, website: 'https://way.example.org/', emergencyTag: 'no', localName: null });
    expect(parseOverpassHospitals({})).toEqual([]);
  });

  it('treats an Overpass timeout remark as a failure, never as "no hospitals here"', async () => {
    const timedOut = { elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 21 seconds.' };
    const osm = createOsmProvider({ config, fetchImpl: fakeFetch({ status: 200, body: timedOut }, { status: 200, body: { version: 0.6 } }, { status: 200, body: { elements: [] } }) });
    await expect(osm.nearbyHospitals({ lat: 27.7, lng: 85.3, radiusMeters: 1000 })).rejects.toMatchObject({ transient: true, message: expect.stringMatching(/Query timed out/) });
    await expect(osm.nearbyHospitals({ lat: 27.7, lng: 85.3, radiusMeters: 1000 })).rejects.toThrow(/Unexpected Overpass response/);
    expect(await osm.nearbyHospitals({ lat: 27.7, lng: 85.3, radiusMeters: 1000 })).toEqual([]); // a real empty answer
  });

  it('reads OSRM travel times and routes (lng,lat order in URLs)', async () => {
    const fetchImpl = fakeFetch(
      { status: 200, body: { code: 'Ok', durations: [[0, 600.4, null]], distances: [[0, 4200.6, null]] } },
      { status: 200, body: { code: 'Ok', routes: [{ duration: 610, distance: 4300, geometry: { coordinates: [[85.3, 27.7], [85.31234567, 27.71234567]] } }] } },
      { status: 200, body: { code: 'NoRoute', routes: [] } },
    );
    const osm = createOsmProvider({ config, fetchImpl });
    const times = await osm.travelTimes({ lat: 27.7, lng: 85.3 }, [{ lat: 27.71, lng: 85.31 }, { lat: 28, lng: 84 }]);
    expect(times).toEqual([{ durationSeconds: 600, distanceMeters: 4201 }, null]);
    expect(fetchImpl.calls[0].url).toBe('https://osrm.test/table/v1/driving/85.3,27.7;85.31,27.71;84,28?sources=0&annotations=duration,distance');

    const route = await osm.route({ lat: 27.7, lng: 85.3 }, { lat: 27.71, lng: 85.31 });
    expect(route).toEqual({ durationSeconds: 610, distanceMeters: 4300, path: [[27.7, 85.3], [27.71235, 85.31235]] });
    expect(fetchImpl.calls[1].url).toBe('https://osrm.test/route/v1/driving/85.3,27.7;85.31,27.71?overview=simplified&geometries=geojson');
    await expect(osm.route({ lat: 27.7, lng: 85.3 }, { lat: 27.71, lng: 85.31 })).rejects.toThrow(/NoRoute/);

    expect(osm.navigationUrl({ lat: 27.7, lng: 85.3 }, { lat: 27.71, lng: 85.31 })).toBe('https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=27.7,85.3;27.71,85.31');
  });
});

describe('Google provider (request format and parsing; not run against the live API)', () => {
  it('sends the key in a header with a field mask, never in the URL', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: { places: [{ displayName: { text: 'Patan Hospital' }, formattedAddress: 'Lagankhel, Lalitpur', location: { latitude: 27.668, longitude: 85.32 }, primaryType: 'hospital' }] } });
    const google = createGoogleProvider({ config, fetchImpl });
    expect(await google.geocode('patan hospital')).toEqual([{ label: 'Patan Hospital, Lagankhel, Lalitpur', lat: 27.668, lng: 85.32, kind: 'hospital' }]);
    const { url, init } = fetchImpl.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(url).not.toContain('test-key');
    expect(init.headers['X-Goog-Api-Key']).toBe('test-key');
    expect(init.headers['X-Goog-FieldMask']).toContain('places.location');
    expect(JSON.parse(init.body)).toMatchObject({ textQuery: 'patan hospital', regionCode: 'NP' });
  });

  it('lists hospitals, dropping permanently closed ones and flagging temporary closures', async () => {
    const places = [
      { id: 'a', displayName: { text: 'Open Hospital' }, location: { latitude: 27.7, longitude: 85.3 }, websiteUri: 'https://open.example.org', googleMapsUri: 'https://maps.google.com/?cid=1', nationalPhoneNumber: '01-5555555', businessStatus: 'OPERATIONAL' },
      { id: 'b', displayName: { text: 'Closed Hospital' }, location: { latitude: 27.7, longitude: 85.3 }, businessStatus: 'CLOSED_PERMANENTLY' },
      { id: 'c', displayName: { text: 'Paused Hospital' }, location: { latitude: 27.7, longitude: 85.3 }, businessStatus: 'CLOSED_TEMPORARILY' },
    ];
    const fetchImpl = fakeFetch({ status: 200, body: { places } });
    const google = createGoogleProvider({ config, fetchImpl });
    const items = await google.nearbyHospitals({ lat: 27.7, lng: 85.3, radiusMeters: 80_000 });
    expect(JSON.parse(fetchImpl.calls[0].init.body).locationRestriction.circle.radius).toBe(50_000);
    expect(items.map((p) => p.providerId)).toEqual(['a', 'c']);
    expect(items[0]).toMatchObject({ phone: '01-5555555', website: 'https://open.example.org/', temporarilyClosed: false, emergencyTag: null });
    expect(items[1].temporarilyClosed).toBe(true);
    expect(parseGooglePlaces({})).toEqual([]);
  });

  it('reads route matrix and route durations ("123s") and draws no route line', async () => {
    const fetchImpl = fakeFetch(
      { status: 200, body: [{ originIndex: 0, destinationIndex: 1, duration: '300s', distanceMeters: 2000, condition: 'ROUTE_EXISTS' }, { originIndex: 0, destinationIndex: 0, condition: 'ROUTE_NOT_FOUND' }] },
      { status: 200, body: { routes: [{ duration: '615.4s', distanceMeters: 4300 }] } },
    );
    const google = createGoogleProvider({ config, fetchImpl });
    expect(await google.travelTimes({ lat: 27.7, lng: 85.3 }, [{ lat: 27.6, lng: 85.2 }, { lat: 27.71, lng: 85.31 }])).toEqual([null, { durationSeconds: 300, distanceMeters: 2000 }]);
    expect(await google.route({ lat: 27.7, lng: 85.3 }, { lat: 27.71, lng: 85.31 })).toEqual({ durationSeconds: 615, distanceMeters: 4300, path: null });
  });
});

describe('matching platform hospitals with map places', () => {
  const platform = { name: 'Bir Hospital', location: { lat: 27.7046, lng: 85.3135 } };

  it('measures straight-line distance', () => {
    // Kathmandu to Pokhara is about 142 km in a straight line.
    expect(haversineMeters({ lat: 27.7172, lng: 85.324 }, { lat: 28.2096, lng: 83.9856 }) / 1000).toBeCloseTo(142.4, 1);
  });

  it('compares names without filler words, case or accents', () => {
    expect(similarNames('Bir Hospital', 'BIR HOSPITAL PVT. LTD.')).toBe(true);
    expect(similarNames('Tribhuvan University Teaching Hospital', 'Tribhuvan University Teaching Hospital (TUTH)')).toBe(true);
    expect(similarNames('Patan Hospital', 'Bir Hospital')).toBe(false);
    expect(similarNames('Hospital', 'Hospital')).toBe(false); // nothing left to compare
    expect(similarNames('Hôpital Saint-Élan', 'hopital saint elan')).toBe(true);
    expect(similarNames('वीर अस्पताल', 'वीर अस्पताल')).toBe(true);
    expect(similarNames('वीर अस्पताल', 'वर अस्पताल')).toBe(false);
  });

  it('treats a place as the same hospital when very close, or close with a similar name', () => {
    expect(isSamePlace(platform, { name: 'Something else', location: { lat: 27.7049, lng: 85.3136 } })).toBe(true); // ~35 m
    expect(isSamePlace(platform, { name: 'Bir Hospital', location: { lat: 27.7065, lng: 85.3135 } })).toBe(true); // ~210 m
    expect(isSamePlace(platform, { name: 'Other', localName: 'वीर अस्पताल', location: { lat: 27.7065, lng: 85.3135 } })).toBe(false);
    expect(isSamePlace(platform, { name: 'Bir Hospital', location: { lat: 27.7146, lng: 85.3135 } })).toBe(false); // ~1.1 km
  });
});
