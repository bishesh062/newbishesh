/**
 * Small cryptographic helpers for opaque tokens (refresh, email verification, password reset).
 * Only a SHA-256 hash of each token is stored in the database, so a database leak does not
 * reveal usable tokens.
 */
import crypto from 'node:crypto';

export function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** Human-friendly reference codes such as RX-7K3M9Q2P (no ambiguous 0/O/1/I characters). */
export function referenceCode(prefix, length = 8) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return `${prefix}-${out}`;
}
