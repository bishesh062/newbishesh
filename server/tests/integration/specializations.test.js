import { beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, anon, createAdmin, createDoctor, createUser, getApp, login, resetDatabase, uniqueEmail } from '../helpers.js';
import { DEFAULT_SPECIALIZATIONS } from '../../src/modules/specializations/defaults.js';
import { Specialization } from '../../src/modules/specializations/specialization.model.js';

const registration = (specialization) => ({ name: 'Dr. Synthetic Doctor', email: uniqueEmail('doctor'), phone: '9851234567', password: PASSWORD, acceptTerms: true, licenseNumber: `NMC-${Date.now()}`, specialization });

describe('Specialisations stored in MongoDB', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('starts from the first list and serves the active names in order', async () => {
    const meta = await (await anon()).get('/api/meta');
    expect(meta.body.data.specializations).toEqual([...DEFAULT_SPECIALIZATIONS]);
    expect(await Specialization.countDocuments()).toBe(DEFAULT_SPECIALIZATIONS.length);
    // A second request does not insert the list again.
    await (await anon()).get('/api/meta');
    expect(await Specialization.countDocuments()).toBe(DEFAULT_SPECIALIZATIONS.length);
  });

  it('lets administrators add, order, retire and reactivate; registration accepts only active ones', async () => {
    const admin = await login((await createAdmin()).email);
    const added = await admin.post('/api/admin/specializations').send({ name: 'Geriatrics', sortOrder: 15 });
    expect(added.status).toBe(201);
    const meta = (await (await anon()).get('/api/meta')).body.data.specializations;
    expect(meta.slice(0, 3)).toEqual(['General Practice', 'Geriatrics', 'Family Medicine']);
    expect((await (await anon()).post('/api/auth/register/doctor').send(registration('Geriatrics'))).status).toBe(201);

    expect((await admin.post('/api/admin/specializations').send({ name: '  geriatrics ' })).body.error.code).toBe('DUPLICATE_SPECIALIZATION');

    const list = (await admin.get('/api/admin/specializations')).body.data;
    expect(list.find((s) => s.name === 'Geriatrics')).toMatchObject({ active: true, doctorCount: 1 });

    // Retired: no longer offered, but the doctor who has it keeps it.
    await admin.patch(`/api/admin/specializations/${added.body.data.id}`).send({ active: false }).expect(200);
    expect((await (await anon()).get('/api/meta')).body.data.specializations).not.toContain('Geriatrics');
    const refused = await (await anon()).post('/api/auth/register/doctor').send(registration('Geriatrics'));
    expect(refused.status).toBe(400);
    expect(refused.body.error.details).toEqual([{ path: 'specialization', message: 'Choose a specialization from the list' }]);
    expect((await admin.get('/api/admin/specializations')).body.data.find((s) => s.name === 'Geriatrics')).toMatchObject({ active: false, doctorCount: 1 });

    await admin.patch(`/api/admin/specializations/${added.body.data.id}`).send({ active: true }).expect(200);
    expect((await (await anon()).get('/api/meta')).body.data.specializations).toContain('Geriatrics');
  });

  it('keeps at least one specialisation available, and only administrators can change the list', async () => {
    const admin = await login((await createAdmin()).email);
    const all = (await admin.get('/api/admin/specializations')).body.data;
    await Specialization.updateMany({ _id: { $ne: all[0].id } }, { $set: { active: false } });
    expect((await admin.patch(`/api/admin/specializations/${all[0].id}`).send({ active: false })).status).toBe(409);

    const doctor = await createDoctor();
    const asDoctor = await login(doctor.user.email);
    expect((await asDoctor.post('/api/admin/specializations').send({ name: 'Made up' })).status).toBe(403);
    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.get('/api/admin/specializations')).status).toBe(403);
  });
});
