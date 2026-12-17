import { describe, expect, it } from 'vitest';
import { formatDate, formatNPR, fromDateTimeInputValue, setDisplayTimeZone, toDateInputValue, toDateTimeInputValue } from './format.js';

describe('format helpers', () => {
  it('formats dates in the display time zone, including custom component formats', () => {
    setDisplayTimeZone('Asia/Kathmandu');
    // 2026-12-31T20:00Z is already 1 January in Nepal (UTC+5:45).
    expect(toDateInputValue('2026-12-31T20:00:00Z')).toBe('2027-01-01');
    expect(formatDate('2026-12-31T20:00:00Z', { weekday: 'short' })).toBe('Fri');
    expect(formatDate('2026-12-31T20:00:00Z')).toBe('1 Jan 2027');
    expect(formatDate(null)).toBe('—');
  });

  it('reads and writes date-time inputs in the display time zone, not the browser\'s', () => {
    setDisplayTimeZone('Asia/Kathmandu');
    expect(toDateTimeInputValue('2026-12-31T20:00:00Z')).toBe('2027-01-01T01:45');
    expect(fromDateTimeInputValue('2027-01-01T01:45')).toBe('2026-12-31T20:00:00.000Z');
    expect(fromDateTimeInputValue('')).toBe('');
    expect(toDateTimeInputValue(null)).toBe('');
    // Across a daylight-saving change (New York moved from UTC-4 to UTC-5 on 1 November 2026).
    setDisplayTimeZone('America/New_York');
    expect(fromDateTimeInputValue('2026-10-31T09:00')).toBe('2026-10-31T13:00:00.000Z');
    expect(fromDateTimeInputValue('2026-11-02T09:00')).toBe('2026-11-02T14:00:00.000Z');
    expect(toDateTimeInputValue('2026-11-02T14:00:00Z')).toBe('2026-11-02T09:00');
    setDisplayTimeZone('Asia/Kathmandu');
  });

  it('formats Nepali rupees', () => {
    expect(formatNPR(1500)).toMatch(/^Rs\.\s?1,500/);
  });
});
