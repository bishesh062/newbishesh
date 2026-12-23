/**
 * Encrypts authenticator secrets at rest with AES-256-GCM. The key comes from MFA_ENCRYPTION_KEY
 * (32 random bytes, base64 or hex) and is never stored in the database, so a copy of the database
 * alone does not let anyone generate a user's codes. Without a key, two-factor setup is switched
 * off (and says so); recovery codes, which are only hashed, still work.
 */
import crypto from 'node:crypto';
import { env } from '../../config/env.js';

const VERSION = 'v1';

function key() {
  return env.mfaEncryptionKey ?? null;
}

export const mfaConfigured = () => Boolean(key());

export function encryptSecret(plain) {
  const k = key();
  if (!k) throw new Error('MFA_ENCRYPTION_KEY is not set');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join(':');
}

export function decryptSecret(stored) {
  const k = key();
  if (!k) throw new Error('MFA_ENCRYPTION_KEY is not set');
  const [version, iv, tag, data] = String(stored).split(':');
  if (version !== VERSION || !iv || !tag || !data) throw new Error('Unrecognised encrypted secret');
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
