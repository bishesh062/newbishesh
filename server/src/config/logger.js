/**
 * Structured application logger (pino).
 *
 * Logs are JSON in production so log platforms can index them. Set LOG_PRETTY=true in
 * development for human-readable output. Secrets and tokens are redacted automatically.
 */
import pino from 'pino';
import { env } from './env.js';

const options = {
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  base: { service: 'healthcare-api' },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.refreshToken',
    ],
    censor: '[redacted]',
  },
};

if (env.LOG_PRETTY && !env.isProduction) {
  options.transport = { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } };
}

export const logger = pino(options);
