/**
 * Rate limiters. The default in-memory store suits a single server instance; when running
 * several instances behind a load balancer, plug in a shared store (e.g. Redis) — see
 * docs/architecture.md#scaling.
 */
import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';

function limiter({ windowMs, limit, message }) {
  if (!env.RATE_LIMIT_ENABLED) return (req, res, next) => next();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({ error: { code: 'RATE_LIMITED', message, requestId: req.id } }),
  });
}

/** General API ceiling per client IP. */
export const apiLimiter = limiter({ windowMs: 60_000, limit: 300, message: 'Too many requests. Please slow down.' });

/** Login and registration attempts. Account lockout additionally protects individual accounts. */
export const authLimiter = limiter({
  windowMs: 15 * 60_000,
  limit: 30,
  message: 'Too many sign-in attempts from this network. Please wait a few minutes.',
});

/** Emails triggered by anonymous users (password reset, resend verification). */
export const emailLimiter = limiter({
  windowMs: 60 * 60_000,
  limit: 10,
  message: 'Too many email requests. Please try again later.',
});

/** Personal data export (a large read per request). */
export const dataExportLimiter = limiter({
  windowMs: 60 * 60_000,
  limit: 5,
  message: 'You have downloaded your data several times in the last hour. Please try again later.',
});

/** Public, unauthenticated search endpoints that may call paid external APIs (maps). */
export const externalApiLimiter = limiter({
  windowMs: 60_000,
  limit: 30,
  message: 'Too many location searches. Please wait a moment.',
});
