import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getApp, resetDatabase, lastEmailTo, tokenFromEmail, uniqueEmail, PASSWORD, login, createUser } from '../helpers.js';
import { User } from '../../src/modules/users/user.model.js';
import { Session } from '../../src/modules/auth/session.model.js';
import { PractitionerProfile } from '../../src/modules/practitioners/practitionerProfile.model.js';

function cookieValue(setCookie) {
  const c = (setCookie ?? []).find((h) => h.startsWith('hc_refresh='));
  return c ? c.split(';')[0] : null;
}

describe('Authentication', () => {
  let app;
  beforeEach(async () => {
    app = await getApp();
    await resetDatabase();
  });

  describe('patient registration', () => {
    it('creates a patient account and sends a verification email', async () => {
      const email = uniqueEmail('patient');
      const res = await request(app).post('/api/auth/register').send({
        name: 'Sita Sharma',
        email,
        phone: '9841234567',
        password: PASSWORD,
        acceptTerms: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.user).toMatchObject({ email, roles: ['patient'], emailVerified: false, phone: '+9779841234567' });
      expect(res.body.data.user.passwordHash).toBeUndefined();

      const message = await lastEmailTo(email);
      expect(message.subject).toMatch(/verify/i);
      const token = tokenFromEmail(message);
      expect(token).toBeTruthy();

      const verify = await request(app).post('/api/auth/verify-email').send({ token });
      expect(verify.status).toBe(200);
      expect((await User.findOne({ email })).emailVerified).toBe(true);

      // Tokens are single-use.
      const again = await request(app).post('/api/auth/verify-email').send({ token });
      expect(again.status).toBe(400);
    });

    it('rejects weak passwords, invalid phones and missing terms with field errors', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'X',
        email: 'not-an-email',
        phone: '12',
        password: 'short',
        acceptTerms: false,
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      const paths = res.body.error.details.map((d) => d.path);
      expect(paths).toEqual(expect.arrayContaining(['email', 'phone', 'password', 'acceptTerms']));
    });

    it('rejects a duplicate email', async () => {
      const email = uniqueEmail();
      await createUser({ email });
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Dup', email, phone: '9841234567', password: PASSWORD, acceptTerms: true });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });

    it('never lets registration grant elevated roles', async () => {
      const email = uniqueEmail();
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Sneaky', email, phone: '9841234567', password: PASSWORD, acceptTerms: true, roles: ['super_admin'] });
      expect(res.status).toBe(201);
      expect(res.body.data.user.roles).toEqual(['patient']);
    });
  });

  describe('doctor registration', () => {
    it('creates an unverified practitioner profile in draft', async () => {
      const email = uniqueEmail('doctor');
      const res = await request(app).post('/api/auth/register/doctor').send({
        name: 'Dr. Hari Thapa',
        email,
        phone: '9851234567',
        password: PASSWORD,
        acceptTerms: true,
        licenseNumber: 'NMC-12345',
        specialization: 'Pediatrics',
      });
      expect(res.status).toBe(201);
      const session = await login(email);
      expect(session.body.profiles.practitioner.verificationStatus).toBe('draft');
      expect(session.body.portals.map((p) => p.key)).toEqual(['doctor']);
      // The typed "Dr." is not repeated in front of the separate title ("Dr. Dr. Hari Thapa").
      expect(await PractitionerProfile.findOne({ licenseNumber: 'NMC-12345' }).lean()).toMatchObject({ title: 'Dr.', displayName: 'Hari Thapa' });
    });
  });

  describe('login, refresh and logout', () => {
    it('signs in, rotates the refresh token, and detects refresh-token reuse', async () => {
      const user = await createUser({ roles: ['patient'] });
      const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeTruthy();
      const first = cookieValue(res.headers['set-cookie']);
      expect(first).toBeTruthy();
      expect(res.headers['set-cookie'].join(';')).toMatch(/HttpOnly/i);

      const me = await request(app).get('/api/me').set('Authorization', `Bearer ${res.body.data.accessToken}`);
      expect(me.status).toBe(200);
      expect(me.body.data.portals[0].key).toBe('patient');

      const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', first);
      expect(refreshed.status).toBe(200);
      const second = cookieValue(refreshed.headers['set-cookie']);
      expect(second).not.toEqual(first);

      // The old token within the grace window gets a "retry" answer, not a revocation.
      const raced = await request(app).post('/api/auth/refresh').set('Cookie', first);
      expect(raced.status).toBe(409);
      expect(raced.body.error.code).toBe('REFRESH_TOKEN_ROTATED');

      // Outside the grace window, re-use of an old token revokes the session entirely.
      await Session.updateMany({}, { $set: { rotatedAt: new Date(Date.now() - 5 * 60_000) } });
      const reuse = await request(app).post('/api/auth/refresh').set('Cookie', first);
      expect(reuse.status).toBe(401);
      const afterTheft = await request(app).post('/api/auth/refresh').set('Cookie', second);
      expect(afterTheft.status).toBe(401);
    });

    it('rejects wrong passwords with a generic message and locks after repeated failures', async () => {
      const user = await createUser({ roles: ['patient'] });
      const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@example.test', password: 'Whatever123' });
      const wrong = await request(app).post('/api/auth/login').send({ email: user.email, password: 'Wrong-pass1' });
      expect(unknown.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(unknown.body.error.message).toBe(wrong.body.error.message);

      for (let i = 0; i < 4; i += 1) {
        await request(app).post('/api/auth/login').send({ email: user.email, password: 'Wrong-pass1' });
      }
      const locked = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      expect(locked.status).toBe(429);
    });

    it('blocks NoSQL operator injection in the login body', async () => {
      const res = await request(app).post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
      expect(res.status).toBe(400);
    });

    it('logs out the current session', async () => {
      const user = await createUser({ roles: ['patient'] });
      const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      const cookie = cookieValue(res.headers['set-cookie']);
      expect((await request(app).post('/api/auth/logout').set('Cookie', cookie)).status).toBe(204);
      expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    });

    it('rejects refresh requests from a foreign origin (CSRF defence)', async () => {
      const user = await createUser({ roles: ['patient'] });
      const res = await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD });
      const cookie = cookieValue(res.headers['set-cookie']);
      const evil = await request(app).post('/api/auth/refresh').set('Cookie', cookie).set('Origin', 'https://evil.example');
      expect(evil.status).toBe(403);
    });

    it('denies suspended accounts', async () => {
      const user = await createUser({ roles: ['patient'] });
      const session = await login(user.email);
      await User.updateOne({ _id: user._id }, { $set: { status: 'suspended' } });
      expect((await session.get('/api/me')).status).toBe(403);
      expect((await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD })).status).toBe(403);
    });

    it('requires a token for protected routes', async () => {
      expect((await request(app).get('/api/me')).status).toBe(401);
      expect((await request(app).get('/api/me').set('Authorization', 'Bearer not-a-jwt')).status).toBe(401);
    });
  });

  describe('passwords and sessions', () => {
    it('resets a forgotten password and signs out all sessions', async () => {
      const user = await createUser({ roles: ['patient'] });
      const session = await login(user.email);

      const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'missing@example.test' });
      expect(unknown.status).toBe(200); // no account enumeration

      expect((await request(app).post('/api/auth/forgot-password').send({ email: user.email })).status).toBe(200);
      const token = tokenFromEmail(await lastEmailTo(user.email));
      const reset = await request(app).post('/api/auth/reset-password').send({ token, password: 'N3wPassword!' });
      expect(reset.status).toBe(200);

      expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(session.cookie))).status).toBe(401);
      expect((await request(app).post('/api/auth/login').send({ email: user.email, password: PASSWORD })).status).toBe(401);
      expect((await request(app).post('/api/auth/login').send({ email: user.email, password: 'N3wPassword!' })).status).toBe(200);
    });

    it('changes the password, keeping this device and signing out the others', async () => {
      const user = await createUser({ roles: ['patient'] });
      const deviceA = await login(user.email);
      const deviceB = await login(user.email);

      const wrong = await deviceA.post('/api/auth/change-password').send({ currentPassword: 'nope', newPassword: 'An0therPass' });
      expect(wrong.status).toBe(400);

      const ok = await deviceA.post('/api/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'An0therPass' });
      expect(ok.status).toBe(200);
      expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(deviceA.cookie))).status).toBe(200);
      expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(deviceB.cookie))).status).toBe(401);
    });

    it('lists and revokes sessions belonging only to the current user', async () => {
      const user = await createUser({ roles: ['patient'] });
      const other = await createUser({ roles: ['patient'] });
      const a = await login(user.email);
      await login(user.email);
      const otherSession = await login(other.email);

      const list = await a.get('/api/auth/sessions');
      expect(list.body.data).toHaveLength(2);
      expect(list.body.data.filter((s) => s.current)).toHaveLength(1);

      const otherSessions = await otherSession.get('/api/auth/sessions');
      const foreignId = otherSessions.body.data[0].id;
      expect((await a.delete(`/api/auth/sessions/${foreignId}`)).status).toBe(404);

      const mine = list.body.data.find((s) => !s.current).id;
      expect((await a.delete(`/api/auth/sessions/${mine}`)).status).toBe(204);
    });
  });
});
