/**
 * Display formatting. Dates are shown in the user's time zone (default Asia/Kathmandu) and
 * money in Nepalese Rupees.
 */
import { DEFAULT_TIMEZONE } from './config.js';

let userTimeZone = DEFAULT_TIMEZONE;
export function setDisplayTimeZone(tz) {
  userTimeZone = tz || DEFAULT_TIMEZONE;
}

const nprFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'NPR', maximumFractionDigits: 2 });

/** Formats an amount in rupees ("Rs. 1,250.50"). */
export function formatNPR(rupees) {
  if (rupees == null || Number.isNaN(Number(rupees))) return '—';
  return nprFormatter.format(Number(rupees)).replace('NPR', 'Rs.');
}

const COMPONENT_OPTIONS = ['weekday', 'day', 'month', 'year'];

/** Date in the display time zone. Pass component options (weekday, day, month, year) for custom formats. */
export function formatDate(value, options = {}) {
  if (!value) return '—';
  const custom = COMPONENT_OPTIONS.some((k) => k in options);
  return new Intl.DateTimeFormat('en-GB', { ...(custom ? {} : { dateStyle: 'medium' }), timeZone: userTimeZone, ...options }).format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: userTimeZone }).format(new Date(value));
}

export function formatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: userTimeZone }).format(new Date(value));
}

/** Calendar date (YYYY-MM-DD) in the display time zone — used for date inputs. */
export function toDateInputValue(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: userTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
  return parts;
}

export function getDisplayTimeZone() {
  return userTimeZone;
}

function wallClockParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** Offset of a time zone from UTC at an instant, in milliseconds (Kathmandu: +5:45). */
function zoneOffsetMs(date, timeZone) {
  const p = wallClockParts(date, timeZone);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" in the display time zone, for <input type="datetime-local">. */
export function toDateTimeInputValue(value) {
  if (!value) return '';
  const p = wallClockParts(new Date(value), userTimeZone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/**
 * Reads a datetime-local value as a time in the display time zone (not the browser's) and
 * returns it as an ISO string. Returns '' for an empty or malformed value.
 */
export function fromDateTimeInputValue(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? '');
  if (!m) return '';
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  // Guess with the offset at the wall time, then correct once with the offset at the guess
  // (only differs near a daylight-saving change).
  const first = wall - zoneOffsetMs(new Date(wall), userTimeZone);
  return new Date(wall - zoneOffsetMs(new Date(first), userTimeZone)).toISOString();
}

export function formatRelative(value) {
  if (!value) return '—';
  const diff = (new Date(value).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return formatDate(value);
}

export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function titleCase(value) {
  return String(value ?? '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDistance(meters) {
  if (meters == null) return '';
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}
