/**
 * Environment configuration.
 *
 * Every setting the server reads from process.env is declared and validated here, in one
 * place. If a value is missing or malformed the server refuses to start with a clear message,
 * instead of failing later in a confusing way.
 *
 * Real values live in `server/.env` (never committed). `server/.env.example` documents them.
 */
import crypto from 'node:crypto';
import { z } from 'zod';

/** Parses "true"/"false"/"1"/"0" into a boolean with a default. */
const bool = (defaultValue) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(defaultValue ? 'true' : 'false')
    .transform((v) => v === 'true' || v === '1');

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: bool(false),

  // Database
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/healthcare_dev'),
  MONGODB_AUTO_INDEX: bool(true),

  // Product name shown in emails and generated documents (placeholder; change before launch).
  APP_NAME: z.string().trim().min(1).max(60).default('Sahayog Health'),

  // Web client / CORS. CLIENT_URL is used to build links in emails.
  CLIENT_URL: z.url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.string().default('false'),
  // Optional: path to the built web app (client/dist). When set, the API also serves it, so one
  // process answers both the pages and /api (see docs/deployment.md).
  CLIENT_DIST_DIR: optionalString,
  // Origin the web app may load map tiles from (Content-Security-Policy img-src). Must match the
  // client's VITE_MAP_TILE_URL.
  MAP_TILE_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .default('https://tile.openstreetmap.org')
    .transform((v) => new URL(v).origin),
  // Interactive API reference at /api/docs and /api/openapi.json. Default: on, except in production.
  API_DOCS_ENABLED: z.enum(['true', 'false', '1', '0']).optional(),

  // Authentication
  JWT_ACCESS_SECRET: optionalString,
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  // Encrypts two-factor (authenticator app) secrets at rest: 32 random bytes, base64 or hex.
  // Generate with `openssl rand -base64 32`. Without it, two-factor sign-in cannot be turned on.
  // Keep it with your other secrets: if it is lost, users with two-factor sign-in need their
  // recovery codes (or an administrator reset).
  MFA_ENCRYPTION_KEY: optionalString,
  COOKIE_SECURE: bool(false),
  COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  RATE_LIMIT_ENABLED: bool(true),
  // mongo: counts shared by every API process (stored in MongoDB); memory: per process.
  RATE_LIMIT_STORE: z.enum(['mongo', 'memory']).default('mongo'),

  // Email
  EMAIL_PROVIDER: z.enum(['console', 'memory', 'smtp', 'resend']).default('console'),
  EMAIL_FROM: z.string().default('Healthcare Platform <no-reply@example.com>'),
  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,
  RESEND_API_KEY: optionalString,

  // SMS (optional; no live provider is wired yet — see docs/setup.md)
  SMS_PROVIDER: z.enum(['none', 'console']).default('none'),

  // Browser push (Web Push / VAPID). Generate keys with `npm run vapid-keys -w server`.
  VAPID_PUBLIC_KEY: optionalString,
  VAPID_PRIVATE_KEY: optionalString,
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),

  // Maps and places
  MAPS_PROVIDER: z.enum(['osm', 'google', 'none']).default('osm'),
  GOOGLE_MAPS_SERVER_API_KEY: optionalString,
  OSM_USER_AGENT: z.string().default('HealthcarePlatform/0.1 (development build)'),
  OVERPASS_URL: z.url().default('https://overpass-api.de/api/interpreter'),
  OSRM_URL: z.url().default('https://router.project-osrm.org'),
  NOMINATIM_URL: z.url().default('https://nominatim.openstreetmap.org'),
  MAPS_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),

  // File storage
  // gridfs: uploaded files in MongoDB (shared by every process, included in database backups);
  // local: files on this machine's disk in STORAGE_LOCAL_DIR.
  STORAGE_DRIVER: z.enum(['gridfs', 'local']).default('gridfs'),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(10),

  // Background jobs
  RUN_JOBS_IN_PROCESS: bool(true),
  JOB_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000),

  // Localisation
  DEFAULT_TIMEZONE: z.string().default('Asia/Kathmandu'),
  DEFAULT_CURRENCY: z.string().default('NPR'),
});

function loadEnv() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = { ...parsed.data };

  env.isProduction = env.NODE_ENV === 'production';
  env.isTest = env.NODE_ENV === 'test';
  env.corsOrigins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  if (env.MFA_ENCRYPTION_KEY) {
    const raw = env.MFA_ENCRYPTION_KEY.trim();
    const bytes = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (bytes.length !== 32) throw new Error('Invalid environment configuration:\n  - MFA_ENCRYPTION_KEY: must be 32 bytes, base64 or hex (openssl rand -base64 32)');
    env.mfaEncryptionKey = bytes;
  }
  delete env.MFA_ENCRYPTION_KEY;
  env.apiDocsEnabled = env.API_DOCS_ENABLED === undefined ? !env.isProduction : ['true', '1'].includes(env.API_DOCS_ENABLED);

  if (env.isProduction) {
    const fatal = [];
    if (!env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET.length < 32) {
      fatal.push('JWT_ACCESS_SECRET must be set to a random string of at least 32 characters.');
    }
    if (!env.COOKIE_SECURE) fatal.push('COOKIE_SECURE must be true in production (cookies over HTTPS only).');
    if (!process.env.MONGODB_URI) fatal.push('MONGODB_URI must be set explicitly in production.');
    const local = (url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
    if (!env.CLIENT_URL.startsWith('https://') && !local(env.CLIENT_URL)) {
      fatal.push('CLIENT_URL must use https:// in production (links in emails point to it).');
    }
    if (env.EMAIL_PROVIDER === 'console' || env.EMAIL_PROVIDER === 'memory') {
      fatal.push('EMAIL_PROVIDER must be a real provider (smtp or resend) in production.');
    }
    if (fatal.length) throw new Error(`Unsafe production configuration:\n  - ${fatal.join('\n  - ')}`);
  } else if (!env.JWT_ACCESS_SECRET) {
    // Development convenience: a random secret per process. Access tokens are short-lived and the
    // client silently refreshes them, so a restart only costs one extra refresh request.
    env.JWT_ACCESS_SECRET = crypto.randomBytes(48).toString('hex');
    env.jwtSecretIsEphemeral = true;
  }

  return Object.freeze(env);
}

export const env = loadEnv();
