import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { anon, createAdmin, createUser, getApp, lastEmailTo, login, PASSWORD, resetDatabase } from '../helpers.js';
import { User } from '../../src/modules/users/user.model.js';
import { Session } from '../../src/modules/auth/session.model.js';
import { AuditLog } from '../../src/modules/audit/auditLog.model.js';
import { codeAt, stepAt } from '../../src/modules/auth/totp.js';

// Codes depend on the clock: move Date.now forward in whole 30-second steps when a test needs a
// fresh code (each code is accepted once).
let offsetMs = 0;
const realNow = Date.now.bind(Date);
const nextStep = () => {
  offsetMs += 30_000;
};
const codeNow = (secret) => codeAt(secret, stepAt(Date.now()));

async function withMfa() {
  const user = await createUser({ roles: ['patient'], name: 'Synthetic Two Factor' });
  const api = await login(user.email);
  const other = await login(user.email); // a second device
  const setup = await api.post('/api/auth/mfa/setup').send({ password: PASSWORD });
  expect(setup.status).toBe(200);
  const { secret } = setup.body.data;
  nextStep();
  const enabled = await api.post('/api/auth/mfa/enable').send({ code: codeNow(secret) });
  expect(enabled.status).toBe(200);
  return { user, api, other, secret, recoveryCodes: enabled.body.data.recoveryCodes };
}

async function passwordStep(email) {
  const res = await (await anon()).post('/api/auth/login').send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return res;
}

describe('Two-factor sign-in', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
    offsetMs = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offsetMs);
  });
  afterEach(() => vi.restoreAllMocks());

  it('is set up with the password and a code, stores the secret encrypted, and signs other devices out', async () => {
    const user = await createUser({ roles: ['patient'] });
    const api = await login(user.email);
    const other = await login(user.email);
    expect((await api.get('/api/auth/mfa')).body.data).toEqual({ enabled: false, enabledAt: null, recoveryCodesLeft: 0, available: true });

    const wrongPassword = await api.post('/api/auth/mfa/setup').send({ password: 'nope' });
    expect(wrongPassword.body.error.details).toEqual([{ path: 'password', message: 'Password is incorrect' }]);

    const setup = await api.post('/api/auth/mfa/setup').send({ password: PASSWORD });
    const { secret, otpauthUri } = setup.body.data;
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUri).toContain(`secret=${secret}`);
    const stored = await User.findById(user._id).select('+mfaPendingSecret').lean();
    expect(stored.mfaPendingSecret).toMatch(/^v1:/);
    expect(stored.mfaPendingSecret).not.toContain(secret);

    const wrong = await api.post('/api/auth/mfa/enable').send({ code: codeAt(secret, stepAt(Date.now()) + 5) });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details[0].path).toBe('code');

    const ok = await api.post('/api/auth/mfa/enable').send({ code: codeNow(secret) });
    expect(ok.status).toBe(200);
    const codes = ok.body.data.recoveryCodes;
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);

    const after = await User.findById(user._id).select('+mfaSecret +mfaRecoveryCodes +mfaPendingSecret').lean();
    expect(after.mfaEnabled).toBe(true);
    expect(after.mfaPendingSecret).toBeUndefined();
    expect(after.mfaSecret).not.toContain(secret);
    expect(after.mfaRecoveryCodes.join()).not.toContain(codes[0].replace('-', ''));

    // This device stays signed in; the other one is signed out.
    expect((await api.get('/api/me')).body.data.user.mfaEnabled).toBe(true);
    expect((await Session.findOne({ user: user._id, revokedReason: 'mfa_enabled' }))).not.toBeNull();
    expect((await api.get('/api/auth/mfa')).body.data).toMatchObject({ enabled: true, recoveryCodesLeft: 10 });
    expect((await lastEmailTo(user.email)).subject).toBe('Two-factor sign-in is on');
    expect(await AuditLog.exists({ action: 'auth.mfa.enable' })).toBeTruthy();
    // The secret and codes never appear in API responses about the user.
    expect(JSON.stringify((await api.get('/api/me')).body)).not.toMatch(/mfaSecret|mfaRecoveryCodes|v1:/);
    expect(other.token).toBeTruthy();
    expect((await api.post('/api/auth/mfa/setup').send({ password: PASSWORD })).body.error.code).toBe('MFA_ALREADY_ENABLED');
  });

  it('asks for a code after the password, accepts each code once, and ends the attempt after five wrong codes', async () => {
    const { user, secret } = await withMfa();
    const first = await passwordStep(user.email);
    expect(first.body.data).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
    expect(first.headers['set-cookie']).toBeUndefined();

    const a = await anon();
    const wrong = await a.post('/api/auth/login/mfa').send({ mfaToken: first.body.data.mfaToken, code: codeAt(secret, stepAt(Date.now()) + 7) });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toMatchObject({ code: 'INVALID_MFA_CODE', message: expect.stringContaining('4 attempt(s) left') });

    nextStep();
    const code = codeNow(secret);
    const ok = await a.post('/api/auth/login/mfa').send({ mfaToken: first.body.data.mfaToken, code });
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toBeTruthy();
    expect(ok.body.data.user.mfaEnabled).toBe(true);
    expect(ok.headers['set-cookie'].join()).toContain('hc_refresh=');
    // The token works once.
    expect((await a.post('/api/auth/login/mfa').send({ mfaToken: first.body.data.mfaToken, code })).body.error.code).toBe('MFA_CHALLENGE_EXPIRED');

    // The same code cannot be used again, even with a new password step.
    const second = await passwordStep(user.email);
    expect((await a.post('/api/auth/login/mfa').send({ mfaToken: second.body.data.mfaToken, code })).body.error.code).toBe('INVALID_MFA_CODE');

    // Five wrong codes end the attempt; the right code no longer helps.
    const third = await passwordStep(user.email);
    for (let i = 0; i < 5; i += 1) await a.post('/api/auth/login/mfa').send({ mfaToken: third.body.data.mfaToken, code: '000000' === codeNow(secret) ? '111111' : '000000' });
    nextStep();
    expect((await a.post('/api/auth/login/mfa').send({ mfaToken: third.body.data.mfaToken, code: codeNow(secret) })).body.error.code).toBe('MFA_CHALLENGE_EXPIRED');

    // A token with neither or both factors is refused by validation.
    expect((await a.post('/api/auth/login/mfa').send({ mfaToken: third.body.data.mfaToken })).status).toBe(400);
  });

  it('accepts each recovery code once, in any case and spacing, and tells the person', async () => {
    const { user, recoveryCodes } = await withMfa();
    const a = await anon();
    const step = await passwordStep(user.email);
    const loose = ` ${recoveryCodes[3].toLowerCase().replace('-', ' ')} `;
    const ok = await a.post('/api/auth/login/mfa').send({ mfaToken: step.body.data.mfaToken, recoveryCode: loose });
    expect(ok.status).toBe(200);
    expect(ok.body.data.recoveryCodesLeft).toBe(9);
    expect((await lastEmailTo(user.email)).subject).toBe('A recovery code was used');
    expect(await AuditLog.exists({ action: 'auth.mfa.recovery_code_used', actor: user._id })).toBeTruthy();

    const again = await passwordStep(user.email);
    expect((await a.post('/api/auth/login/mfa').send({ mfaToken: again.body.data.mfaToken, recoveryCode: recoveryCodes[3] })).body.error.code).toBe('INVALID_MFA_CODE');
  });

  it('needs the password and a second factor to turn it off or make new recovery codes', async () => {
    const { user, api, secret, recoveryCodes } = await withMfa();
    nextStep();
    expect((await api.post('/api/auth/mfa/recovery-codes').send({ password: 'wrong', code: codeNow(secret) })).body.error.details[0].path).toBe('password');
    const fresh = await api.post('/api/auth/mfa/recovery-codes').send({ password: PASSWORD, code: codeNow(secret) });
    expect(fresh.body.data.recoveryCodes).toHaveLength(10);
    // Old codes stopped working.
    expect((await api.post('/api/auth/mfa/disable').send({ password: PASSWORD, recoveryCode: recoveryCodes[0] })).body.error.details[0].path).toBe('recoveryCode');

    const off = await api.post('/api/auth/mfa/disable').send({ password: PASSWORD, recoveryCode: fresh.body.data.recoveryCodes[0] });
    expect(off.status).toBe(200);
    const stored = await User.findById(user._id).select('+mfaSecret +mfaRecoveryCodes').lean();
    expect(stored).toMatchObject({ mfaEnabled: false });
    expect(stored.mfaSecret).toBeUndefined();
    expect(stored.mfaRecoveryCodes).toBeUndefined();
    expect((await passwordStep(user.email)).body.data.accessToken).toBeTruthy();
    expect((await lastEmailTo(user.email)).subject).toBe('Two-factor sign-in is off');
  });

  it('can be reset by a Super Admin, with a reason, audited and emailed; nobody else can', async () => {
    const { user } = await withMfa();
    const patient = await login((await createUser({ roles: ['patient'] })).email);
    expect((await patient.post(`/api/admin/users/${user._id}/mfa-reset`).send({ reason: 'x' })).status).toBe(403);

    const admin = await login((await createAdmin()).email);
    expect((await admin.post(`/api/admin/users/${user._id}/mfa-reset`).send({})).status).toBe(400);
    const res = await admin.post(`/api/admin/users/${user._id}/mfa-reset`).send({ reason: 'Lost phone; identity checked by video call' });
    expect(res.status).toBe(200);
    expect(await AuditLog.exists({ action: 'admin.user.mfa_reset', resourceId: String(user._id) })).toBeTruthy();
    expect((await lastEmailTo(user.email)).subject).toBe('Two-factor sign-in was reset');
    expect((await passwordStep(user.email)).body.data.accessToken).toBeTruthy();
    expect((await admin.post(`/api/admin/users/${user._id}/mfa-reset`).send({ reason: 'again' })).body.error.code).toBe('INVALID_STATE');
  });

  it('refuses the second step for an account suspended after the password step', async () => {
    const { user, secret } = await withMfa();
    const step = await passwordStep(user.email);
    await User.updateOne({ _id: user._id }, { status: 'suspended' });
    nextStep();
    const res = await request(await getApp()).post('/api/auth/login/mfa').send({ mfaToken: step.body.data.mfaToken, code: codeNow(secret) });
    expect(res.status).toBe(403);
  });
});
