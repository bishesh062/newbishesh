/**
 * Access tokens are short-lived JWTs sent in the Authorization header (kept in memory by the
 * browser app, never in localStorage). Refresh tokens are opaque random strings stored in an
 * httpOnly cookie that JavaScript cannot read; the database stores only their hash.
 */
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';

const ISSUER = 'healthcare-api';
const AUDIENCE = 'healthcare-web';
export const REFRESH_COOKIE = 'hc_refresh';

export function signAccessToken(user, sessionId) {
  return jwt.sign({ sid: String(sessionId), roles: user.roles ?? [] }, env.JWT_ACCESS_SECRET, {
    subject: String(user._id),
    expiresIn: env.JWT_ACCESS_TTL_SECONDS,
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE });
}

export function setRefreshCookie(res, token, expiresAt) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/auth',
    expires: expiresAt,
  });
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: env.COOKIE_SAMESITE, path: '/api/auth' });
}
