/**
 * Reusable Zod building blocks shared by every module's validators.
 */
import { z } from 'zod';
import { DateTime } from 'luxon';
import { env } from '../config/env.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id');

export const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')).pipe(z.string().max(254));

/** Password policy: 8–128 characters with at least one letter and one number. */
export const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

/**
 * Accepts Nepali numbers in common local formats and international E.164 numbers,
 * and normalises them to E.164 ("+977...").
 *   9841234567     -> +9779841234567   (mobile)
 *   01-4123456     -> +97714123456     (Kathmandu landline)
 *   +1 415 555 0100 -> +14155550100    (international)
 */
export function normalizePhone(raw) {
  if (typeof raw !== 'string') return null;
  let v = raw.trim().replace(/[\s\-().]/g, '');
  if (v.startsWith('00')) v = `+${v.slice(2)}`;
  if (/^9[78]\d{8}$/.test(v)) v = `+977${v}`;
  else if (/^0\d{6,9}$/.test(v)) v = `+977${v.slice(1)}`;
  else if (/^977\d{7,10}$/.test(v)) v = `+${v}`;
  return /^\+\d{8,15}$/.test(v) ? v : null;
}

export const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const normalized = normalizePhone(v);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid phone number (e.g. 98XXXXXXXX or +977...)' });
      return z.NEVER;
    }
    return normalized;
  });

export const optionalPhone = z.union([z.literal('').transform(() => undefined), phone]).optional();

/** Calendar date in YYYY-MM-DD form, converted to a Date at UTC midnight. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .transform((v, ctx) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
      ctx.addIssue({ code: 'custom', message: 'Enter a real calendar date' });
      return z.NEVER;
    }
    return d;
  });

/** Today's calendar date (YYYY-MM-DD) in the platform's time zone (Asia/Kathmandu by default). */
export const todayInDefaultZone = () => DateTime.now().setZone(env.DEFAULT_TIMEZONE).toISODate();

/**
 * Expiry dates (medicine batches, pharmacy licences) are calendar dates stored as UTC midnight.
 * Something "expires on" its date: it is expired once the platform's day (Nepal by default) has
 * reached that date, so compare `expiresOn <= expiryCutoff(now)`. Comparing with the UTC clock
 * instead would switch over at 05:45 in Nepal.
 */
export const expiryCutoff = (now = new Date()) =>
  new Date(`${DateTime.fromJSDate(now).setZone(env.DEFAULT_TIMEZONE).toISODate()}T00:00:00Z`);

/**
 * A calendar date that is not after today, where "today" is the platform's day, not UTC's: just
 * after midnight in Nepal it is still the previous day in UTC, and comparing with the UTC clock
 * would refuse today's date for the first 5 hours 45 minutes of every day.
 */
export const isoDateUpToToday = (message = 'The date cannot be in the future') =>
  isoDate.refine((d) => d.toISOString().slice(0, 10) <= todayInDefaultZone(), message);

export const isoDateTime = z.iso.datetime({ offset: true }).transform((v) => new Date(v));

/** 24-hour clock time "HH:mm". */
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time HH:mm');

/** Money entered in rupees (max 2 decimal places), converted to integer paisa for storage. */
export const moneyToMinor = z
  .number({ error: 'Enter an amount' })
  .nonnegative('Amount cannot be negative')
  .max(100_000_000, 'Amount is too large')
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'Use at most 2 decimal places')
  .transform((n) => Math.round(n * 100));

/**
 * A public web address: http(s) with a real domain only. (Plain z.url() also accepts
 * javascript: and data: URLs, which must never become links.)
 */
export const webUrl = (message = 'Enter a full web address, e.g. https://example.org', max = 500) =>
  z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: message }).max(max);

export const latitude = z.coerce.number().min(-90).max(90);
export const longitude = z.coerce.number().min(-180).max(180);

/** GeoJSON point input as { lat, lng } -> stored as { type: 'Point', coordinates: [lng, lat] }. */
export const geoPointInput = z
  .object({ lat: latitude, lng: longitude })
  .transform(({ lat, lng }) => ({ type: 'Point', coordinates: [lng, lat] }));

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Trimmed text with a max length; empty strings become undefined. */
export const text = (max = 500) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .transform((v) => (v === '' ? undefined : v));

export const requiredText = (max = 200, label = 'This field') =>
  z.string().trim().min(1, `${label} is required`).max(max, `Must be at most ${max} characters`);

/** Nepal-friendly address; every part optional except district/province for organisations. */
export const addressInput = z.object({
  line1: text(200).optional(),
  locality: text(120).optional(),
  ward: text(10).optional(),
  municipality: text(120).optional(),
  district: text(80).optional(),
  province: text(80).optional(),
  country: z.string().trim().length(2).toUpperCase().default('NP'),
  postalCode: text(12).optional(),
});
