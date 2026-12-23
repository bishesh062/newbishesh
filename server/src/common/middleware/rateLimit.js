/**
 * Rate limiters. With RATE_LIMIT_STORE=mongo (the default) the counts live in MongoDB and are
 * shared by every API process; with "memory" each process counts on its own and forgets on
 * restart. If the store fails (database unreachable), requests are let through rather than
 * blocked: a counter must never stand between someone and the emergency pages.
 */
import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { MongoRateLimitStore } from './rateLimitStore.js';

function limiter({ name, windowMs, limit, message }) {
  if (!env.RATE_LIMIT_ENABLED) return (req, res, next) => next();
  return rateLimit({
    windowMs,
    limit,
    store: env.RATE_LIMIT_STORE === 'mongo' ? new MongoRateLimitStore(name) : undefined,
    passOnStoreError: true,
    logger: {
      warn: (err) => logger.warn({ err, limiter: name }, 'Rate limiter warning'),
      error: (err) => logger.warn({ err, limiter: name }, 'Rate-limit store unavailable; request allowed'),
    },
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({ error: { code: 'RATE_LIMITED', message, requestId: req.id } }),
  });
}

/** General API ceiling per client IP. */
export const apiLimiter = limiter({ name: 'api', windowMs: 60_000, limit: 300, message: 'Too many requests. Please slow down.' });

/** Login and registration attempts. Account lockout additionally protects individual accounts. */
export const authLimiter = limiter({
  name: 'auth',
  windowMs: 15 * 60_000,
  limit: 30,
  message: 'Too many sign-in attempts from this network. Please wait a few minutes.',
});

/** Emails triggered by anonymous users (password reset, resend verification). */
export const emailLimiter = limiter({
  name: 'email',
  windowMs: 60 * 60_000,
  limit: 10,
  message: 'Too many email requests. Please try again later.',
});

/** Personal data export (a large read per request). */
export const dataExportLimiter = limiter({
  name: 'dataExport',
  windowMs: 60 * 60_000,
  limit: 5,
  message: 'You have downloaded your data several times in the last hour. Please try again later.',
});

/** Public, unauthenticated search endpoints that may call paid external APIs (maps). */
export const externalApiLimiter = limiter({
  name: 'externalApi',
  windowMs: 60_000,
  limit: 30,
  message: 'Too many location searches. Please wait a moment.',
});
