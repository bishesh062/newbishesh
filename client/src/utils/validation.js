/** Client-side validation that mirrors the server rules (the server re-validates everything). */
import { z } from 'zod';
import { apiFieldErrors } from '../services/api.js';

export const emailSchema = z.string().trim().min(1, 'Enter your email address').pipe(z.email('Enter a valid email address'));
export const passwordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .max(128, 'At most 128 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');
export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Enter a phone number')
  .regex(/^[+\d][\d\s\-()]{6,20}$/, 'Enter a valid phone number, e.g. 98XXXXXXXX');
export const requiredText = (label, max = 200) => z.string().trim().min(1, `${label} is required`).max(max, `At most ${max} characters`);
export const optionalText = (max = 500) => z.string().trim().max(max, `At most ${max} characters`).optional().or(z.literal(''));

/** Copies server-side field errors onto a react-hook-form form. Returns true if any were applied. */
export function applyServerErrors(error, setError) {
  const fields = apiFieldErrors(error);
  for (const [path, message] of Object.entries(fields)) setError(path, { type: 'server', message });
  return Object.keys(fields).length > 0;
}

/** Removes empty strings so optional fields are omitted rather than sent as "". */
export function compact(obj) {
  if (Array.isArray(obj)) return obj.map(compact);
  if (obj && typeof obj === 'object' && !(obj instanceof Date)) {
    return Object.fromEntries(
      Object.entries(obj)
        .filter(([, v]) => v !== '' && v !== undefined && v !== null)
        .map(([k, v]) => [k, compact(v)]),
    );
  }
  return obj;
}

/** Reads a nested react-hook-form error by dotted path, e.g. errorAt(errors, 'contact.phone'). */
export function errorAt(errors, path) {
  return path.split('.').reduce((node, key) => node?.[key], errors)?.message;
}
