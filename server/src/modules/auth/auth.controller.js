/**
 * HTTP layer for authentication. Reads the request, calls the service, shapes the response.
 */
import * as authService from './auth.service.js';
import { REFRESH_COOKIE, clearRefreshCookie, setRefreshCookie } from './tokens.js';
import { serializeUser } from '../users/user.model.js';
import { getAccountOverview } from '../users/users.service.js';
import { recordAudit } from '../audit/audit.service.js';
import * as mfaService from './mfa.service.js';

const meta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });

const REGISTERED_MESSAGE =
  'Account created. We sent a verification link to your email address. You can sign in now; some features unlock after verification.';

export async function registerPatient(req, res) {
  const user = await authService.registerPatient(req.body);
  res.status(201).json({ data: { user: serializeUser(user), message: REGISTERED_MESSAGE } });
}

export async function registerDoctor(req, res) {
  const user = await authService.registerPractitioner(req.body);
  res.status(201).json({
    data: {
      user: serializeUser(user),
      message: `${REGISTERED_MESSAGE} Complete your professional profile and upload your credentials to request verification.`,
    },
  });
}

export async function login(req, res) {
  const result = await authService.login(req.body, meta(req));
  if (result.mfaRequired) {
    res.json({ data: { mfaRequired: true, mfaToken: result.mfaToken } });
    return;
  }
  setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
  const overview = await getAccountOverview(result.user._id);
  res.json({ data: { accessToken: result.accessToken, ...overview } });
}

export async function loginMfa(req, res) {
  const result = await authService.completeMfaLogin(req.body, meta(req));
  setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
  const overview = await getAccountOverview(result.user._id);
  if (result.recoveryCodesLeft !== undefined) {
    await recordAudit(req, { actor: result.user._id, actorRoles: result.user.roles, action: 'auth.mfa.recovery_code_used', resourceType: 'user', resourceId: result.user._id, metadata: { left: result.recoveryCodesLeft } });
  }
  res.json({ data: { accessToken: result.accessToken, ...overview, ...(result.recoveryCodesLeft !== undefined ? { recoveryCodesLeft: result.recoveryCodesLeft } : {}) } });
}

export async function mfaStatus(req, res) {
  res.json({ data: await mfaService.status(req.auth.userId) });
}

export async function mfaSetup(req, res) {
  res.json({ data: await mfaService.startSetup(req.auth.userId, req.body) });
}

export async function mfaEnable(req, res) {
  const data = await mfaService.enable(req.auth.userId, req.auth.sessionId, req.body, { revokeOtherSessions: authService.revokeAllSessions });
  await recordAudit(req, { action: 'auth.mfa.enable', resourceType: 'user', resourceId: req.auth.userId });
  res.json({ data: { ...data, message: 'Two-factor sign-in is on. Other devices were signed out.' } });
}

export async function mfaDisable(req, res) {
  await mfaService.disable(req.auth.userId, req.body);
  await recordAudit(req, { action: 'auth.mfa.disable', resourceType: 'user', resourceId: req.auth.userId });
  res.json({ data: { message: 'Two-factor sign-in is off.' } });
}

export async function mfaRecoveryCodes(req, res) {
  const data = await mfaService.regenerateRecoveryCodes(req.auth.userId, req.body);
  await recordAudit(req, { action: 'auth.mfa.recovery_codes', resourceType: 'user', resourceId: req.auth.userId });
  res.json({ data });
}

export async function refresh(req, res) {
  try {
    const result = await authService.refresh(req.cookies?.[REFRESH_COOKIE], meta(req));
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    const overview = await getAccountOverview(result.user._id);
    res.json({ data: { accessToken: result.accessToken, ...overview } });
  } catch (err) {
    if (err.code !== 'REFRESH_TOKEN_ROTATED') clearRefreshCookie(res);
    throw err;
  }
}

export async function logout(req, res) {
  await authService.logout(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  res.status(204).end();
}

export async function logoutAll(req, res) {
  await authService.revokeAllSessions(req.auth.userId);
  clearRefreshCookie(res);
  res.status(204).end();
}

export async function verifyEmail(req, res) {
  await authService.verifyEmail(req.body.token);
  res.json({ data: { message: 'Your email address is verified. Thank you!' } });
}

export async function resendVerification(req, res) {
  await authService.resendVerification(req.auth.userId);
  res.json({ data: { message: 'A new verification email is on its way.' } });
}

export async function forgotPassword(req, res) {
  await authService.forgotPassword(req.body.email);
  res.json({ data: { message: 'If an account exists for that email, a password reset link has been sent.' } });
}

export async function resetPassword(req, res) {
  await authService.resetPassword(req.body.token, req.body.password);
  clearRefreshCookie(res);
  res.json({ data: { message: 'Your password has been reset. Please sign in with your new password.' } });
}

export async function changePassword(req, res) {
  await authService.changePassword(req.auth.userId, req.auth.sessionId, req.body);
  res.json({ data: { message: 'Password changed. Other devices have been signed out.' } });
}

export async function listSessions(req, res) {
  res.json({ data: await authService.listSessions(req.auth.userId, req.auth.sessionId) });
}

export async function revokeSession(req, res) {
  await authService.revokeSession(req.auth.userId, req.params.sessionId);
  res.status(204).end();
}
