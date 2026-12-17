import { describe, expect, it } from 'vitest';
import { checkAgainstPrescription, courseEndDate, isSlot, nextDoseAfter, parseFrequency, slotsBetween } from '../../src/modules/medications/schedule.js';

const read = (text, opts) => {
  const f = parseFrequency(text, opts);
  return [f.kind, f.dosesPerDay, f.everyDays, f.daysPerWeek, f.everyHours];
};

describe('parseFrequency', () => {
  it('reads common English, abbreviated, pattern and Nepali frequencies', () => {
    expect(read('once daily at night')).toEqual(['daily', 1, 1, null, null]);
    expect(parseFrequency('once daily at night').suggestedTimes).toEqual(['21:00']);
    expect(read('Twice daily for 1 week')).toEqual(['daily', 2, 1, null, null]);
    expect(read('TDS after food')).toEqual(['daily', 3, 1, null, null]);
    expect(read('QID')).toEqual(['daily', 4, 1, null, null]);
    expect(read('3 times a day')).toEqual(['daily', 3, 1, null, null]);
    expect(read('1-0-1')).toEqual(['daily', 2, 1, null, null]);
    expect(parseFrequency('0-0-1').suggestedTimes).toEqual(['20:00']);
    expect(read('½-0-½')).toEqual(['daily', 2, 1, null, null]);
    expect(read('every 8 hours')).toEqual(['daily', 3, 1, null, 8]);
    expect(read('q6h')).toEqual(['daily', 4, 1, null, 6]);
    expect(read('alternate days')).toEqual(['every_n_days', 1, 2, null, null]);
    expect(read('once a week')).toEqual(['weekly', 1, null, 1, null]);
    expect(read('twice a week')).toEqual(['weekly', 1, null, 2, null]);
    expect(read('दिनको दुई पटक')).toEqual(['daily', 2, 1, null, null]);
    expect(read('दिनमा ३ पटक')).toEqual(['daily', 3, 1, null, null]);
  });

  it('never gives timed reminders to "when needed" or single doses, and admits what it cannot read', () => {
    expect(read('every 6 hours when needed')[0]).toBe('as_needed');
    expect(read('twice daily', { asNeeded: true })[0]).toBe('as_needed');
    expect(read('SOS')[0]).toBe('as_needed');
    expect(read('stat')[0]).toBe('one_time');
    expect(read('as directed')[0]).toBe('unrecognized');
    expect(read('every 5 hours')[0]).toBe('unrecognized');
    expect(read('1 tablet for 5 day')[0]).toBe('unrecognized'); // "5 day" is a duration, not 5 times a day
  });
});

describe('checkAgainstPrescription', () => {
  const ok = { everyDays: 1, weekdays: [] };
  it('requires the prescribed number of times, spacing and repeat', () => {
    expect(checkAgainstPrescription(parseFrequency('BD'), { ...ok, times: ['08:00', '20:00'] })).toEqual([]);
    expect(checkAgainstPrescription(parseFrequency('BD'), { ...ok, times: ['08:00'] })[0].path).toBe('times');
    expect(checkAgainstPrescription(parseFrequency('BD'), { ...ok, times: ['08:00', '20:00'], everyDays: 2 })[0].path).toBe('everyDays');
    expect(checkAgainstPrescription(parseFrequency('every 8 hours'), { ...ok, times: ['06:00', '14:00', '22:00'] })).toEqual([]);
    expect(checkAgainstPrescription(parseFrequency('every 8 hours'), { ...ok, times: ['08:00', '12:00', '20:00'] }).map((i) => i.message)).toEqual([
      'Your prescription says every 8 hours: space the times about 8 hours apart.',
    ]);
    expect(checkAgainstPrescription(parseFrequency('twice a week'), { ...ok, times: ['09:00'], weekdays: [1] })[0].path).toBe('weekdays');
    expect(checkAgainstPrescription(parseFrequency('as directed'), { ...ok, times: [] })[0].message).toBe('Choose at least one reminder time.');
    expect(checkAgainstPrescription(parseFrequency('as directed'), { ...ok, times: ['23:00', '00:30'] })[0].message).toBe('Reminder times must be at least 2 hours apart.'); // 90 minutes across midnight
  });
});

describe('dose times', () => {
  const base = { mode: 'scheduled', everyDays: 1, weekdays: [] };

  it('works in Nepal time (UTC+5:45) and ends with the course', () => {
    const s = { ...base, times: ['20:00', '08:00'], timezone: 'Asia/Kathmandu', startDate: '2026-12-17', endDate: courseEndDate('2026-12-17', 2) };
    expect(s.endDate).toBe('2026-12-18');
    expect(nextDoseAfter(s, new Date('2026-12-17T00:00:00Z')).toISOString()).toBe('2026-12-17T02:15:00.000Z');
    expect(slotsBetween(s, new Date('2026-12-16T00:00:00Z'), new Date('2027-01-01T00:00:00Z')).map((d) => d.toISOString())).toEqual([
      '2026-12-17T02:15:00.000Z',
      '2026-12-17T14:15:00.000Z',
      '2026-12-18T02:15:00.000Z',
      '2026-12-18T14:15:00.000Z',
    ]);
    expect(nextDoseAfter(s, new Date('2026-12-18T14:15:00Z'))).toBeNull();
    expect(isSlot(s, new Date('2026-12-18T02:15:00Z'))).toBe(true);
    expect(isSlot(s, new Date('2026-12-18T02:16:00Z'))).toBe(false);
  });

  it('repeats on chosen weekdays or every N days', () => {
    const weekly = { ...base, times: ['09:00'], timezone: 'Asia/Kathmandu', startDate: '2026-12-17', endDate: null, weekdays: [1, 4] };
    expect(slotsBetween(weekly, new Date('2026-12-16T00:00:00Z'), new Date('2026-12-29T00:00:00Z')).map((d) => d.toISOString().slice(0, 10))).toEqual([
      '2026-12-17',
      '2026-12-21',
      '2026-12-24',
      '2026-12-28',
    ]);
    const alternate = { ...base, times: ['09:00'], timezone: 'Asia/Kathmandu', startDate: '2026-12-17', endDate: '2026-12-22', everyDays: 2 };
    expect(slotsBetween(alternate, new Date('2026-12-16T00:00:00Z'), new Date('2027-01-01T00:00:00Z')).map((d) => d.toISOString().slice(0, 10))).toEqual([
      '2026-12-17',
      '2026-12-19',
      '2026-12-21',
    ]);
  });

  it('keeps local clock times across a daylight-saving change', () => {
    const s = { ...base, times: ['08:00'], timezone: 'America/New_York', startDate: '2027-03-13', endDate: '2027-03-15' };
    expect(slotsBetween(s, new Date('2027-03-12T00:00:00Z'), new Date('2027-03-16T00:00:00Z')).map((d) => d.toISOString())).toEqual([
      '2027-03-13T13:00:00.000Z', // EST
      '2027-03-14T12:00:00.000Z', // EDT from 14 March
      '2027-03-15T12:00:00.000Z',
    ]);
  });
});
