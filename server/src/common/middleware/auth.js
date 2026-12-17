/**
 * Authentication and role checks. Every protected route runs these on the server — hiding a
 * button in the React app is never treated as protection.
 */
import { errors } from '../errors.js';
import { env } from '../../config/env.js';
import { verifyAccessToken } from '../../modules/auth/tokens.js';
import { User } from '../../modules/users/user.model.js';

async function resolveAuth(req) {
  const header = req.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return null;
  let payload;
  try {
    payload = verifyAccessToken(header.slice(7).trim());
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw errors.unauthenticated('Your session has expired', 'TOKEN_EXPIRED');
    throw errors.unauthenticated('Invalid access token', 'INVALID_TOKEN');
  }
  const user = await User.findById(payload.sub).lean();
  if (!user) throw errors.unauthenticated('Account not found', 'INVALID_TOKEN');
  if (user.status !== 'active') {
    throw errors.forbidden('This account is not active. Contact support for help.', 'ACCOUNT_INACTIVE');
  }
  // Tokens issued before a password change are rejected (the client then refreshes).
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
    throw errors.unauthenticated('Please sign in again', 'TOKEN_EXPIRED');
  }
  return { userId: String(user._id), sessionId: payload.sid, roles: user.roles ?? [], user };
}

/** Requires a valid access token. Sets req.auth = { userId, sessionId, roles, user }. */
export async function authenticate(req, res, next) {
  const auth = await resolveAuth(req);
  if (!auth) throw errors.unauthenticated();
  req.auth = auth;
  next();
}

/** Attaches req.auth when a token is present; anonymous requests continue. */
export async function optionalAuth(req, res, next) {
  req.auth = (await resolveAuth(req)) ?? null;
  next();
}

/**
 * Like optionalAuth, but a token that cannot be used (expired, invalid, an inactive account, or
 * the account lookup failing) is ignored instead of refused, and the request continues
 * anonymously. For public safety features such as the symptom checker: a session problem must
 * never stand between someone and urgent-care guidance. (optionalAuth refuses such tokens so the
 * web app knows to refresh the session; here the person simply gets the anonymous result.)
 */
export async function bestEffortAuth(req, res, next) {
  try {
    req.auth = (await resolveAuth(req)) ?? null;
  } catch {
    req.auth = null;
  }
  next();
}

export function requireRole(...roles) {
  const middleware = (req, res, next) => {
    if (!req.auth) return next(errors.unauthenticated());
    if (!roles.some((r) => req.auth.roles.includes(r))) {
      return next(errors.forbidden('Your account does not have access to this area', 'ROLE_REQUIRED'));
    }
    return next();
  };
  middleware.openapi = { roles };
  return middleware;
}

export function requireVerifiedEmail(req, res, next) {
  if (!req.auth?.user?.emailVerified) {
    return next(errors.forbidden('Please verify your email address before doing this', 'EMAIL_NOT_VERIFIED'));
  }
  return next();
}

/**
 * CSRF defence for the cookie-authenticated endpoints (refresh/logout). Combined with
 * SameSite cookies, a request whose Origin is not an allowed web client is rejected.
 */
export function verifyOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next(); // non-browser clients and same-origin navigations
  const selfOrigin = `${req.protocol}://${req.get('host')}`;
  if (origin === selfOrigin || env.corsOrigins.includes(origin)) return next();
  return next(errors.forbidden('Request origin not allowed', 'BAD_ORIGIN'));
}
