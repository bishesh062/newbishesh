/**
 * Central error handling. Converts known error types into a consistent JSON shape and hides
 * internal details of unexpected errors from clients (they are logged with the request id).
 */
import mongoose from 'mongoose';
import multer from 'multer';
import { AppError } from '../errors.js';
import { logger } from '../../config/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}`, requestId: req.id } });
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    return new AppError(400, 'VALIDATION_ERROR', 'Some fields are missing or invalid', details);
  }
  if (err instanceof mongoose.Error.CastError) {
    return new AppError(400, 'BAD_REQUEST', `Invalid value for ${err.path}`);
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern ?? err.keyValue ?? {})[0] ?? 'value';
    return new AppError(409, 'DUPLICATE', `A record with this ${field} already exists`);
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'The uploaded file is too large');
    return new AppError(400, 'UPLOAD_ERROR', err.message);
  }
  if (err?.type === 'entity.parse.failed') return new AppError(400, 'BAD_JSON', 'The request body is not valid JSON');
  if (err?.type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large');
  return null;
}

// Express recognises error handlers by their four arguments, so `next` must stay in the signature.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const known = toAppError(err);
  if (!known) {
    logger.error({ err, requestId: req.id }, 'Unhandled error');
    return res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Please try again.', requestId: req.id },
    });
  }
  if (known.status >= 500) logger.error({ err, requestId: req.id }, known.message);
  const body = { code: known.code, message: known.message, requestId: req.id };
  if (known.details) body.details = known.details;
  return res.status(known.status).json({ error: body });
}
