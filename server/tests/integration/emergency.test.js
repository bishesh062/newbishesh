import { beforeEach, describe, expect, it } from 'vitest';
import { anon, createAdmin, createOrganization, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { HospitalDetails } from '../../src/modules/organizations/hospitalDetails.model.js';

describe('Emergency information (public, no login)', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('lists only numbers added by admins, verified ones first, with source and status', async () => {
    const http = await anon();
    expect((await http.get('/api/emergency/contacts')).body.data).toEqual([]);

    const admin = await login((await createAdmin()).email);
    const a = await admin.post('/api/admin/emergency-contacts').send({ name: 'Ambulance (example)', category: 'ambulance', phone: '1 0 2', available24x7: true });
    expect(a.status).toBe(201);
    expect(a.body.data).toMatchObject({ phone: '102', verified: false });
    const b = await admin.post('/api/admin/emergency-contacts').send({ name: 'District line', category: 'police', phone: '+977-1-4000000', coverage: { scope: 'district', district: 'Kaski' } });
    expect(b.body.data.phone).toBe('+97714000000');
    expect((await admin.post('/api/admin/emergency-contacts').send({ name: 'Bad', category: 'police', phone: 'call me' })).status).toBe(400);
    expect((await admin.post('/api/admin/emergency-contacts').send({ name: 'No district', category: 'police', phone: '100', coverage: { scope: 'district' } })).status).toBe(400);

    // Verifying requires a recorded source.
    expect((await admin.post(`/api/admin/emergency-contacts/${a.body.data.id}/verification`).send({ verified: true })).status).toBe(400);
    const verified = await admin.post(`/api/admin/emergency-contacts/${a.body.data.id}/verification`).send({ verified: true, sourceName: 'Official government website', sourceUrl: 'https://example.gov.np/emergency' });
    expect(verified.body.data).toMatchObject({ verified: true, source: { name: 'Official government website' } });

    // National numbers everywhere; district numbers only for that district.
    expect((await http.get('/api/emergency/contacts')).body.data.map((c) => c.name)).toEqual(['Ambulance (example)']);
    const kaski = (await http.get('/api/emergency/contacts?district=Kaski')).body.data;
    expect(kaski.map((c) => [c.name, c.verified])).toEqual([['Ambulance (example)', true], ['District line', false]]);

    // Changing a verified number makes it unverified again.
    const changed = await admin.patch(`/api/admin/emergency-contacts/${a.body.data.id}`).send({ phone: '103' });
    expect(changed.body.data.verified).toBe(false);
    const renamed = await admin.patch(`/api/admin/emergency-contacts/${b.body.data.id}`).send({ active: false });
    expect(renamed.body.data.active).toBe(false);
    expect((await http.get('/api/emergency/contacts?district=Kaski')).body.data).toHaveLength(1);

    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.post('/api/admin/emergency-contacts').send({ name: 'X', category: 'police', phone: '100' })).status).toBe(403);
  });

  it('finds verified hospitals near a point, nearest first', async () => {
    // Kathmandu (default helper location), Pokhara, and an unverified one next door.
    const { org: ktm } = await createOrganization({ name: 'Kathmandu Hospital' });
    const { org: pokhara } = await createOrganization({ name: 'Pokhara Hospital', location: [83.9856, 28.2096], district: 'Kaski', province: 'Gandaki' });
    await createOrganization({ name: 'Unverified Hospital', verified: false, location: [85.325, 27.718] });
    await createOrganization({ name: 'A Pharmacy', type: 'pharmacy', location: [85.324, 27.717] });
    await HospitalDetails.updateOne({ organization: ktm._id }, { 'emergency.phone': '+97714111111' });

    const http = await anon();
    const near = await http.get('/api/emergency/hospitals/nearby?lat=27.70&lng=85.32');
    expect(near.status).toBe(200);
    expect(near.body.data.map((h) => h.name)).toEqual(['Kathmandu Hospital']);
    expect(near.body.data[0]).toMatchObject({ source: 'platform', verified: true, phone: '+97714111111', emergency: { status: 'available', is24x7: true } });
    expect(near.body.data[0].distanceMeters).toBeGreaterThan(1000);
    expect(near.body.meta.provider.status).toBe('disabled'); // tests run without a map provider

    const wide = await http.get('/api/emergency/hospitals/nearby?lat=27.70&lng=85.32&radiusKm=200');
    expect(wide.body.data.map((h) => h.name)).toEqual(['Kathmandu Hospital', 'Pokhara Hospital']);
    expect(wide.body.data[1].organizationId).toBe(String(pokhara._id));
    expect((await http.get('/api/emergency/hospitals/nearby?lat=200&lng=85')).status).toBe(400);
  });
});
