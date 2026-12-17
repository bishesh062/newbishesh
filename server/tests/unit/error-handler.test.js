/**
 * The central error handler: every kind of failure becomes the standard JSON error, and nothing
 * internal (stack traces, raw messages of unexpected errors) reaches the client.
 */
import { describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import multer from 'multer';
import { errorHandler } from '../../src/common/middleware/errorHandler.js';
import { errors } from '../../src/common/errors.js';
import { logger } from '../../src/config/logger.js';

function handle(err) {
  const res = { statusCode: null, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  errorHandler(err, { id: 'req-1' }, res, () => {});
  return res;
}

describe('errorHandler', () => {
  it('passes application errors through with their details', () => {
    const res = handle(errors.validation([{ path: 'email', message: 'Enter an email' }]));
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Some fields are missing or invalid', requestId: 'req-1', details: [{ path: 'email', message: 'Enter an email' }] } });
  });

  it('turns database validation, bad ids and duplicates into client errors', () => {
    const validation = new mongoose.Error.ValidationError();
    validation.addError('name', new mongoose.Error.ValidatorError({ path: 'name', message: 'Name is required' }));
    expect(handle(validation).body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ path: 'name', message: 'Name is required' }] });

    const cast = new mongoose.Error.CastError('ObjectId', 'nope', '_id');
    expect([handle(cast).statusCode, handle(cast).body.error.code]).toEqual([400, 'BAD_REQUEST']);

    const duplicate = Object.assign(new Error('E11000 duplicate key error'), { code: 11000, keyPattern: { email: 1 } });
    expect(handle(duplicate).statusCode).toBe(409);
    expect(handle(duplicate).body.error).toMatchObject({ code: 'DUPLICATE', message: 'A record with this email already exists' });
    expect(handle(Object.assign(new Error('dup'), { code: 11000 })).body.error.message).toBe('A record with this value already exists');
  });

  it('explains upload and body-parsing problems', () => {
    expect(handle(new multer.MulterError('LIMIT_FILE_SIZE', 'file')).body.error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(handle(new multer.MulterError('LIMIT_FILE_SIZE', 'file')).statusCode).toBe(413);
    expect(handle(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'other')).body.error.code).toBe('UPLOAD_ERROR');
    expect(handle(Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' })).body.error.code).toBe('BAD_JSON');
    expect(handle(Object.assign(new Error('too big'), { type: 'entity.too.large' })).statusCode).toBe(413);
  });

  it('hides unexpected errors behind a generic message and logs them with the request id', () => {
    const log = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const res = handle(new Error('connection string mongodb://user:secret@db failed at /srv/app/x.js:10'));
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Please try again.', requestId: 'req-1' } });
    expect(JSON.stringify(res.body)).not.toMatch(/secret|mongodb|\.js:/);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'req-1' }), 'Unhandled error');

    // Known server-side failures keep their code and are logged too.
    log.mockClear();
    const unavailable = handle(errors.serviceUnavailable('The map service is not responding', 'MAPS_UNAVAILABLE'));
    expect([unavailable.statusCode, unavailable.body.error.code]).toEqual([503, 'MAPS_UNAVAILABLE']);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
