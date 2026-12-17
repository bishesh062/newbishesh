/**
 * Assigns each request an id (echoed in the X-Request-Id header and in error responses, so a
 * user-reported problem can be matched to server logs) and logs one line per completed request.
 */
import crypto from 'node:crypto';
import { logger } from '../../config/logger.js';

export function requestContext(req, res, next) {
  const incoming = req.get('x-request-id');
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);

  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    logger[level](
      { requestId: req.id, method: req.method, url: req.originalUrl.split('?')[0], status: res.statusCode, ms: Math.round(ms) },
      'request',
    );
  });
  next();
}
