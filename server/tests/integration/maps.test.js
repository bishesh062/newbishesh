/**
 * Maps through the API with a fake provider (no real map service is called): nearby hospitals
 * (platform + provider, de-duplicated, nearest first, graceful when the provider fails), place
 * search, directions and travel times. All public, no login.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { anon, createOrganization, getApp, resetDatabase } from '../helpers.js';
import { HospitalDetails } from '../../src/modules/organizations/hospitalDetails.model.js';
import { Organization } from '../../src/modules/organizations/organization.model.js';
import { setMapsProviderForTests } from '../../src/modules/maps/maps.service.js';
import { ProviderError } from '../../src/modules/maps/providers/common.js';

const KTM = { lat: 27.7172, lng: 85.324 };

/** A provider double that records what it was asked and answers from `places`. */
function fakeProvider({ places = [], fail = false, canPlotOnMap = true, name = 'osm' } = {}) {
  const calls = [];
  const maybeFail = () => {
    if (fail === 'transient') throw new ProviderError('upstream timed out', { transient: true });
    if (fail) throw new ProviderError('upstream down');
  };
  return {
    calls,
    name,
    label: name === 'osm' ? 'OpenStreetMap' : 'Google Maps',
    attribution: { text: '© Test map contributors', url: 'https://map.example.org/copyright' },
    canPlotOnMap,
    travelNote: 'Estimated driving time (test provider).',
    async geocode(q) {
      calls.push(['geocode', q]);
      maybeFail();
      return [{ label: `${q}, Kathmandu`, lat: 27.7, lng: 85.3, kind: 'hospital' }];
    },
    async nearbyHospitals(args) {
      calls.push(['nearby', args]);
      maybeFail();
      return places;
    },
    async travelTimes(origin, destinations) {
      calls.push(['travelTimes', origin, destinations]);
      maybeFail();
      return destinations.map((d, i) => (i === 1 ? null : { durationSeconds: 600 + i * 60, distanceMeters: 4000 + i * 500 }));
    },
    async route(origin, destination) {
      calls.push(['route', origin, destination]);
      maybeFail();
      return { durationSeconds: 610, distanceMeters: 4300, path: canPlotOnMap ? [[origin.lat, origin.lng], [destination.lat, destination.lng]] : null };
    },
    navigationUrl: (o, d) => `https://map.example.org/directions?from=${o ? `${o.lat},${o.lng}` : ''}&to=${d.lat},${d.lng}`,
  };
}

const place = (id, name, lat, lng, extra = {}) => ({ providerId: `node/${id}`, name, localName: null, location: { lat, lng }, address: null, phone: null, website: null, emergencyTag: null, lastEditedAt: '2025-01-01T00:00:00Z', sourceUrl: `https://www.openstreetmap.org/node/${id}`, ...extra });

describe('Maps and nearby hospitals (public, no login)', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  afterEach(() => setMapsProviderForTests(null));

  it('combines verified platform hospitals with map places, nearest first, without duplicates', async () => {
    // Platform: Bir Hospital (verified, emergency) and an unverified one that must never appear.
    const { org: bir } = await createOrganization({ name: 'Bir Hospital', location: [85.3135, 27.7046] });
    await Organization.updateOne({ _id: bir._id }, { 'contact.website': 'https://bir.example.org', verifiedAt: new Date('2026-11-01T00:00:00Z'), address: { line1: 'Kantipath', municipality: 'Kathmandu', ward: '22', district: 'Kathmandu' } });
    await HospitalDetails.updateOne({ organization: bir._id }, { 'emergency.phone': '+97714221119', 'emergency.lastConfirmedAt': new Date('2026-12-01T00:00:00Z') });
    await createOrganization({ name: 'Unverified Hospital', verified: false, location: [85.325, 27.718] });

    const provider = fakeProvider({
      places: [
        place(1, 'Bir Hospital Pvt. Ltd.', 27.7055, 85.3138), // same hospital, mapped ~100 m away
        place(2, 'Civil Service Hospital', 27.6866, 85.3389, { emergencyTag: 'yes', phone: '01-4107000', website: 'https://civil.example.org/' }),
        place(3, 'Next Door Clinic Hospital', 27.718, 85.3245),
        place(4, 'Far Away Hospital', 28.2, 83.98), // Pokhara: outside the radius
        place(5, null, 27.71, 85.32), // no name: skipped
      ],
    });
    setMapsProviderForTests(provider);

    const http = await anon();
    const res = await http.get(`/api/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}&radiusKm=10`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.map((h) => h.name)).toEqual(['Next Door Clinic Hospital', 'Bir Hospital', 'Civil Service Hospital']);
    const [nextDoor, platform, civil] = res.body.data;

    expect(platform).toMatchObject({
      id: `platform:${bir._id}`,
      source: 'platform',
      verified: true,
      organizationId: String(bir._id),
      address: 'Kantipath, Kathmandu-22, Kathmandu',
      phone: '+97714221119',
      website: 'https://bir.example.org/',
      emergency: { status: 'available', is24x7: true, lastConfirmedAt: '2026-12-01T00:00:00.000Z' },
      verifiedAt: '2026-11-01T00:00:00.000Z',
      canPlotOnMap: true,
      isDemoData: false,
    });
    expect(platform.directionsUrl).toBe(`https://map.example.org/directions?from=${KTM.lat},${KTM.lng}&to=27.7046,85.3135`);
    expect(civil).toMatchObject({ id: 'osm:node/2', source: 'osm', verified: false, organizationId: null, phone: '01-4107000', emergency: { status: 'listed' }, verifiedAt: null, sourceUrl: 'https://www.openstreetmap.org/node/2', lastEditedAt: '2025-01-01T00:00:00Z' });
    expect(nextDoor.emergency.status).toBe('unknown');
    expect(nextDoor.distanceMeters).toBeLessThan(150);
    expect(platform.distanceMeters).toBeGreaterThan(nextDoor.distanceMeters);

    expect(res.body.meta).toMatchObject({ radiusKm: 10, providerRadiusKm: 10, distance: 'straight_line', platform: { status: 'ok' }, provider: { name: 'osm', status: 'ok', canPlotOnMap: true }, counts: { platform: 1, provider: 2 } });

    // The provider only sees a rounded point (about 100 m), searched slightly wider to compensate.
    expect(provider.calls[0]).toEqual(['nearby', { lat: 27.717, lng: 85.324, radiusMeters: 10200 }]);

    // Only hospitals that list an emergency department (OSM "emergency=yes" counts as listed, not verified).
    const em = await http.get(`/api/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}&radiusKm=10&emergencyOnly=true`);
    expect(em.body.data.map((h) => h.name)).toEqual(['Bir Hospital', 'Civil Service Hospital']);
    expect(provider.calls).toHaveLength(1); // second search served from the cache

    // The emergency API path is the same search.
    const alias = await http.get(`/api/emergency/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}&radiusKm=10&limit=1`);
    expect(alias.body.data.map((h) => h.name)).toEqual(['Next Door Clinic Hospital']);
  });

  it('still returns platform hospitals when the map provider fails or is off, and says so', async () => {
    await createOrganization({ name: 'Kathmandu Hospital' });
    const http = await anon();

    setMapsProviderForTests(fakeProvider({ fail: true }));
    const down = await http.get(`/api/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}`);
    expect(down.status).toBe(200);
    expect(down.body.data.map((h) => h.name)).toEqual(['Kathmandu Hospital']);
    expect(down.body.meta.provider).toMatchObject({ name: 'osm', status: 'unavailable' });
    expect(down.body.meta.providerRadiusKm).toBeNull();

    setMapsProviderForTests(null);
    const off = await http.get(`/api/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}`);
    expect(off.body.data.map((h) => h.name)).toEqual(['Kathmandu Hospital']);
    expect(off.body.meta.provider).toMatchObject({ name: 'none', status: 'disabled' });
    expect(off.body.data[0].directionsUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1/);
  });

  it('stops calling a map service for a while after it fails on its side, and answers at once', async () => {
    await createOrganization({ name: 'Kathmandu Hospital' });
    const http = await anon();
    const provider = fakeProvider({ fail: 'transient' });
    setMapsProviderForTests(provider);

    const first = await http.get(`/api/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}`);
    expect(first.body.meta.provider.status).toBe('unavailable');
    const second = await http.get(`/api/hospitals/nearby?lat=${KTM.lat + 0.01}&lng=${KTM.lng}`);
    expect(second.status).toBe(200);
    expect(second.body.data.map((h) => h.name)).toEqual(['Kathmandu Hospital']); // our own data still there
    expect(second.body.meta.provider.status).toBe('unavailable');
    expect(provider.calls.filter(([kind]) => kind === 'nearby')).toHaveLength(1); // not called again

    // Other services are separate: place search still reaches the provider.
    const geo = await http.get('/api/maps/geocode').query({ q: 'Patan' });
    expect(geo.body.error.code).toBe('MAPS_UNAVAILABLE');
    expect(provider.calls.filter(([kind]) => kind === 'geocode')).toHaveLength(1);
    const geoAgain = await http.get('/api/maps/geocode').query({ q: 'Bhaktapur' });
    expect(geoAgain.body.error.code).toBe('MAPS_BUSY');
    expect(provider.calls.filter(([kind]) => kind === 'geocode')).toHaveLength(1);

    // An ordinary failure (e.g. no route between two points) does not pause the service.
    const plain = fakeProvider({ fail: true });
    setMapsProviderForTests(plain);
    await http.get('/api/maps/directions?from=27.7172,85.324&to=27.7046,85.3135');
    await http.get('/api/maps/directions?from=27.7172,85.324&to=27.6866,85.3389');
    expect(plain.calls.filter(([kind]) => kind === 'route')).toHaveLength(2);
  });

  it('does not search the map provider outside Nepal, and validates the location', async () => {
    const provider = fakeProvider({ places: [place(1, 'London Hospital', 51.5, -0.12)] });
    setMapsProviderForTests(provider);
    const http = await anon();
    const london = await http.get('/api/hospitals/nearby?lat=51.5&lng=-0.12');
    expect(london.status).toBe(200);
    expect(london.body.data).toEqual([]);
    expect(london.body.meta.provider.status).toBe('out_of_area');
    expect(provider.calls).toHaveLength(0);

    expect((await http.get('/api/hospitals/nearby?lat=200&lng=85')).status).toBe(400);
    expect((await http.get('/api/hospitals/nearby?lat=27.7')).status).toBe(400);
    expect((await http.get('/api/hospitals/nearby?lat=27.7&lng=85.3&limit=500')).status).toBe(400);
  });

  it('lists Google places without plotting them (Google terms) and never shows them as verified', async () => {
    setMapsProviderForTests(fakeProvider({ name: 'google', canPlotOnMap: false, places: [{ ...place(1, 'Patan Hospital', 27.668, 85.32), providerId: 'ChIJabc', sourceUrl: 'https://maps.google.com/?cid=1', temporarilyClosed: true }] }));
    const res = await (await anon()).get(`/api/hospitals/nearby?lat=${KTM.lat}&lng=${KTM.lng}`);
    expect(res.body.data[0]).toMatchObject({ id: 'google:ChIJabc', source: 'google', verified: false, canPlotOnMap: false, temporarilyClosed: true, emergency: { status: 'unknown' } });
    expect(res.body.meta.provider).toMatchObject({ name: 'google', canPlotOnMap: false });
  });

  it('finds places by name and reports when map search is unavailable', async () => {
    const http = await anon();
    const off = await http.get('/api/maps/geocode').query({ q: 'Bir Hospital' });
    expect(off.status).toBe(503);
    expect(off.body.error.code).toBe('MAPS_DISABLED');

    const provider = fakeProvider();
    setMapsProviderForTests(provider);
    const found = await http.get('/api/maps/geocode').query({ q: '  Bir   Hospital ' });
    expect(found.status).toBe(200);
    expect(found.body.data).toEqual([{ label: 'Bir Hospital, Kathmandu', lat: 27.7, lng: 85.3, kind: 'hospital' }]);
    expect(found.body.meta.provider).toMatchObject({ name: 'osm', attribution: { text: '© Test map contributors' } });
    await http.get('/api/maps/geocode').query({ q: 'bir hospital' });
    expect(provider.calls).toEqual([['geocode', 'Bir Hospital']]); // cached, case-insensitive

    expect((await http.get('/api/maps/geocode?q=ab')).status).toBe(400);
    expect((await http.get('/api/maps/geocode')).status).toBe(400);

    setMapsProviderForTests(fakeProvider({ fail: true }));
    const down = await http.get('/api/maps/geocode?q=Patan');
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('MAPS_UNAVAILABLE');

    const info = await http.get('/api/maps');
    expect(info.body.data).toMatchObject({ name: 'osm', status: 'ok' });
    const meta = await http.get('/api/meta');
    expect(meta.body.data.features.maps).toHaveProperty('name');
  });

  it('gives driving directions and travel times from the routing service', async () => {
    const provider = fakeProvider();
    setMapsProviderForTests(provider);
    const http = await anon();

    const dir = await http.get('/api/maps/directions?from=27.717234,85.324012&to=27.7046,85.3135');
    expect(dir.status).toBe(200);
    expect(dir.body.data).toMatchObject({ mode: 'driving', durationSeconds: 610, distanceMeters: 4300, note: 'Estimated driving time (test provider).', provider: { name: 'osm' } });
    expect(dir.body.data.path).toHaveLength(2);
    expect(dir.body.data.navigationUrl).toBe('https://map.example.org/directions?from=27.717234,85.324012&to=27.7046,85.3135');
    // The routing service gets the start rounded to about 10 m.
    expect(provider.calls[0]).toEqual(['route', { lat: 27.7172, lng: 85.324 }, { lat: 27.7046, lng: 85.3135 }]);

    const tt = await http.get('/api/maps/travel-times?from=27.7172,85.324&to=27.7046,85.3135;27.6866,85.3389;27.718,85.3245');
    expect(tt.status).toBe(200);
    expect(tt.body.data.items).toEqual([{ durationSeconds: 600, distanceMeters: 4000 }, null, { durationSeconds: 720, distanceMeters: 5000 }]);
    expect(tt.body.data.note).toMatch(/driving time/);

    const eleven = Array.from({ length: 11 }, () => '27.7,85.3').join(';');
    expect((await http.get(`/api/maps/travel-times?from=27.7,85.3&to=${eleven}`)).status).toBe(400);
    const bad = await http.get('/api/maps/directions?from=27.7&to=27.7,85.3');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body.error.details)).toContain('latitude,longitude');
    const abroad = await http.get('/api/maps/directions?from=51.5,-0.12&to=27.7,85.3');
    expect(abroad.status).toBe(400);
    expect(JSON.stringify(abroad.body.error.details)).toContain('Nepal');

    setMapsProviderForTests(fakeProvider({ fail: true }));
    const down = await http.get('/api/maps/travel-times?from=27.7172,85.324&to=27.7046,85.3135');
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('MAPS_UNAVAILABLE');
  });
});
