/**
 * Application errors.
 *
 * Throw an AppError anywhere in a service or controller; the central error handler turns it
 * into a consistent JSON response: { error: { code, message, details?, requestId } }.
 */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const errors = {
  badRequest: (message = 'The request is invalid', details) => new AppError(400, 'BAD_REQUEST', message, details),
  validation: (details, message = 'Some fields are missing or invalid') =>
    new AppError(400, 'VALIDATION_ERROR', message, details),
  unauthenticated: (message = 'Please sign in to continue', code = 'UNAUTHENTICATED') =>
    new AppError(401, code, message),
  forbidden: (message = 'You do not have permission to perform this action', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (resource = 'Resource') => new AppError(404, 'NOT_FOUND', `${resource} not found`),
  conflict: (message, code = 'CONFLICT') => new AppError(409, code, message),
  invalidState: (message) => new AppError(409, 'INVALID_STATE', message),
  payloadTooLarge: (message = 'The uploaded file is too large') => new AppError(413, 'PAYLOAD_TOO_LARGE', message),
  tooManyRequests: (message = 'Too many requests. Please try again later.') =>
    new AppError(429, 'RATE_LIMITED', message),
  serviceUnavailable: (message = 'This service is temporarily unavailable', code = 'SERVICE_UNAVAILABLE') =>
    new AppError(503, code, message),
};
