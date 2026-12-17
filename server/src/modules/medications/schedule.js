/**
 * Pure scheduling helpers for medication reminders (no database access, easy to unit-test).
 *
 *  - parseFrequency(): reads the prescriber's frequency text ("twice daily", "1-0-1", "every 8
 *    hours", "TDS", "दिनको दुई पटक"...) so the app can suggest reminder times and check that the
 *    times a patient picks match the prescription. Text it cannot read is reported as
 *    "unrecognized"; the patient then sets the times themselves and confirms they follow the
 *    instructions. Nothing here changes a dose or the prescribed schedule.
 *  - slot maths: the instants (UTC Dates) at which doses are due, in the schedule's time zone.
 */
import { DateTime } from 'luxon';

export const MAX_TIMES_PER_DAY = 6;
const MIN_GAP_MINUTES = 120;
const EVERY_HOURS_TOLERANCE_MINUTES = 60;

const DEFAULT_TIMES = {
  1: ['08:00'],
  2: ['08:00', '20:00'],
  3: ['08:00', '14:00', '20:00'],
  4: ['07:00', '12:00', '17:00', '21:00'],
  5: ['06:00', '10:00', '14:00', '18:00', '22:00'],
  6: ['02:00', '06:00', '10:00', '14:00', '18:00', '22:00'],
};
const EVERY_HOURS_TIMES = {
  4: ['02:00', '06:00', '10:00', '14:00', '18:00', '22:00'],
  6: ['00:00', '06:00', '12:00', '18:00'],
  8: ['06:00', '14:00', '22:00'],
  12: ['08:00', '20:00'],
  24: ['08:00'],
};
const PATTERN_TIMES = {
  3: ['08:00', '14:00', '20:00'], // morning - afternoon - night
  4: ['07:00', '12:00', '17:00', '21:00'], // morning - noon - evening - night
};
const COUNT_LABEL = { 1: 'Once a day', 2: 'Twice a day', 3: 'Three times a day', 4: 'Four times a day', 5: 'Five times a day', 6: 'Six times a day' };
const WEEK_LABEL = { 1: 'Once a week', 2: 'Two days a week', 3: 'Three days a week', 4: 'Four days a week', 5: 'Five days a week', 6: 'Six days a week' };

const WORD_NUMBERS = { once: 1, one: 1, twice: 2, two: 2, thrice: 3, three: 3, four: 4, five: 5, six: 6 };
const NEPALI_NUMBERS = { एक: 1, दुई: 2, तीन: 3, चार: 4, पाँच: 5, पाच: 5, छ: 6 };
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

function normalise(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function result(kind, fields = {}) {
  return {
    kind,
    dosesPerDay: fields.dosesPerDay ?? null,
    everyDays: fields.everyDays ?? (kind === 'daily' ? 1 : null),
    daysPerWeek: fields.daysPerWeek ?? null,
    everyHours: fields.everyHours ?? null,
    suggestedTimes: fields.suggestedTimes ?? [],
    label: fields.label,
  };
}

/** Time-of-day hint for single daily doses ("at night", "in the morning"). */
function singleDoseTime(t) {
  if (/\b(night|bedtime|bed time|before sleep|at sleep|hs|qhs)\b|राति|सुत्ने/.test(t)) return '21:00';
  if (/\b(evening)\b|बेलुका|साँझ/.test(t)) return '19:00';
  return '08:00';
}

/**
 * Reads a prescription frequency.
 * @returns {{ kind: 'daily'|'every_n_days'|'weekly'|'as_needed'|'one_time'|'unrecognized',
 *   dosesPerDay, everyDays, daysPerWeek, everyHours, suggestedTimes: string[], label: string }}
 */
export function parseFrequency(text, { asNeeded = false } = {}) {
  const t = normalise(text);
  if (asNeeded || /\b(sos|prn|as needed|as required|when needed|if needed|when required|if required|as necessary)\b|आवश्यक|चाहिएमा|परेमा/.test(t)) {
    return result('as_needed', { label: 'When needed (no fixed times)' });
  }
  if (/\b(stat|once only|single dose|one dose only|one time only|immediately)\b/.test(t)) {
    return result('one_time', { label: 'A single dose' });
  }

  // Dose patterns such as 1-0-1, 1-1-1, 0-0-1, 1-1-1-1 (also ½ and 1/2).
  const pattern = t.match(/(?:^|[\s(])((?:[0-9½¼¾.]+(?:\/[0-9]+)?\s*[-+]\s*){2,3}[0-9½¼¾.]+(?:\/[0-9]+)?)(?=$|[\s),.;])/);
  if (pattern) {
    const parts = pattern[1].split(/\s*[-+]\s*/);
    const times = PATTERN_TIMES[parts.length];
    const active = parts.map((p) => !/^0+(\.0+)?$/.test(p));
    const suggestedTimes = times.filter((_, i) => active[i]);
    if (suggestedTimes.length) {
      return result('daily', { dosesPerDay: suggestedTimes.length, suggestedTimes, label: `${COUNT_LABEL[suggestedTimes.length]} (${parts.join('-')})` });
    }
  }

  // Every N hours: "every 8 hours", "8 hourly", "q8h", "8-hrly".
  const hours = t.match(/\b(?:every|each)\s*(\d{1,2})\s*(?:h|hr|hrs|hour|hours)\b/) ?? t.match(/\b(\d{1,2})\s*-?\s*(?:hourly|hrly)\b/) ?? t.match(/\bq\s?(\d{1,2})\s?h\b/);
  if (hours) {
    const n = Number(hours[1]);
    if (EVERY_HOURS_TIMES[n]) {
      const suggestedTimes = EVERY_HOURS_TIMES[n];
      return result('daily', { dosesPerDay: suggestedTimes.length, everyHours: n, suggestedTimes, label: n === 24 ? 'Once a day (every 24 hours)' : `Every ${n} hours (${suggestedTimes.length} times a day)` });
    }
    return result('unrecognized', { label: String(text ?? '').trim() });
  }

  // Every N days / alternate days.
  if (/\b(alternate days?|every other day|every alternate day|on alternate days)\b|एक दिन बिराएर/.test(t)) {
    return result('every_n_days', { dosesPerDay: 1, everyDays: 2, suggestedTimes: [singleDoseTime(t)], label: 'Every other day' });
  }
  const nDays = t.match(/\bevery (\d{1,2}|two|three|four|five|six|seven) days\b/) ?? t.match(/\bevery (third|fourth|fifth) day\b/);
  if (nDays) {
    const ord = { third: 3, fourth: 4, fifth: 5, seven: 7 };
    const n = Number(nDays[1]) || WORD_NUMBERS[nDays[1]] || ord[nDays[1]];
    if (n >= 2 && n <= 30) return result('every_n_days', { dosesPerDay: 1, everyDays: n, suggestedTimes: [singleDoseTime(t)], label: `Every ${n} days` });
  }

  // Weekly: "once a week", "weekly", "twice a week", "3 times weekly". A connecting word is
  // required, so "twice daily for 1 week" is not read as weekly.
  const week =
    t.match(/\b(?:(once|twice|thrice)|(one|two|three|four|five|six|[1-6])\s*(?:times?|x))\s*(?:a|per|every|each)\s*week\b/) ??
    t.match(/\b(?:(once|twice|thrice)|(one|two|three|four|five|six|[1-6])\s*(?:times?|x))\s*weekly\b/) ??
    (/\b(weekly|every week)\b/.test(t) ? [null, 'once'] : null);
  if (week) {
    const word = week[1] ?? week[2];
    const n = Number(word) || WORD_NUMBERS[word];
    if (n >= 1 && n <= 6) return result('weekly', { dosesPerDay: 1, daysPerWeek: n, suggestedTimes: [singleDoseTime(t)], label: WEEK_LABEL[n] });
  }

  // N times a day. Digits need "times"/"x" ("3 times daily", "2x a day"), so "for 5 day" is not a count.
  let count = null;
  const abbreviation = t.match(/\b(od|qd|bd|bid|tds|tid|qid|qds|hs|qhs)\b/);
  if (abbreviation) count = { od: 1, qd: 1, bd: 2, bid: 2, tds: 3, tid: 3, qid: 4, qds: 4, hs: 1, qhs: 1 }[abbreviation[1]];
  const times = t.match(/\b(?:(once|twice|thrice)|(one|two|three|four|five|six|[1-6])\s*(?:times?|x))\s*(?:a|per|each|in a|every)?\s*(?:day|daily)\b/);
  if (times) {
    const word = times[1] ?? times[2];
    count = Number(word) || WORD_NUMBERS[word];
  }
  const nepali = t.match(/दिन(?:को|मा)\s*(एक|दुई|तीन|चार|पाँच|पाच|छ|[1-6])\s*(?:पटक|पल्ट|चोटि)/);
  if (nepali) count = NEPALI_NUMBERS[nepali[1]] ?? Number(nepali[1]);
  if (!count && /\bmorning and (night|evening|bedtime)\b|बिहान\s*(र\s*)?बेलुका/.test(t)) count = 2;
  if (!count && /\b(daily|every day|once a day|per day|a day)\b|दिनहुँ|दैनिक/.test(t)) count = 1;
  if (!count && /\b(at night|at bedtime|bedtime|every night|nightly|in the morning|every morning)\b|राति|बिहान/.test(t)) count = 1;

  if (count >= 1 && count <= MAX_TIMES_PER_DAY) {
    const suggestedTimes = count === 1 ? [singleDoseTime(t)] : DEFAULT_TIMES[count];
    return result('daily', { dosesPerDay: count, suggestedTimes, label: COUNT_LABEL[count] });
  }
  return result('unrecognized', { label: String(text ?? '').trim() });
}

// ----- Checking a patient's chosen times against the prescription -----

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Gaps between consecutive times around the clock, in minutes. */
function circularGaps(times) {
  const mins = [...times].map(minutesOf).sort((a, b) => a - b);
  return mins.map((m, i) => (i + 1 < mins.length ? mins[i + 1] - m : 24 * 60 - m + mins[0]));
}

/**
 * Checks reminder settings against the parsed prescription frequency.
 * Returns validation issues as [{ path, message }] (empty when everything matches).
 */
export function checkAgainstPrescription(freq, { times, everyDays, weekdays }) {
  const issues = [];
  const add = (path, message) => issues.push({ path, message });
  if (new Set(times).size !== times.length) add('times', 'Each reminder time must be different.');
  if (times.length > 1 && Math.min(...circularGaps(times)) < MIN_GAP_MINUTES) add('times', 'Reminder times must be at least 2 hours apart.');
  if (weekdays.length && everyDays !== 1) add('everyDays', 'Choose either days of the week or a repeat interval, not both.');

  switch (freq.kind) {
    case 'daily':
      if (times.length !== freq.dosesPerDay) add('times', `Your prescription says “${freq.label.toLowerCase()}”: choose ${freq.dosesPerDay} reminder time${freq.dosesPerDay === 1 ? '' : 's'}.`);
      if (everyDays !== 1 || weekdays.length) add('everyDays', 'Your prescription is taken every day.');
      if (freq.everyHours && times.length === freq.dosesPerDay && times.length > 1) {
        const target = freq.everyHours * 60;
        if (circularGaps(times).some((g) => Math.abs(g - target) > EVERY_HOURS_TOLERANCE_MINUTES)) {
          add('times', `Your prescription says every ${freq.everyHours} hours: space the times about ${freq.everyHours} hours apart.`);
        }
      }
      break;
    case 'every_n_days':
      if (times.length !== freq.dosesPerDay) add('times', 'Choose one reminder time.');
      if (everyDays !== freq.everyDays || weekdays.length) add('everyDays', `Your prescription says ${freq.label.toLowerCase()}.`);
      break;
    case 'weekly':
      if (times.length !== freq.dosesPerDay) add('times', 'Choose one reminder time.');
      if (weekdays.length !== freq.daysPerWeek) add('weekdays', `Your prescription says ${freq.label.toLowerCase()}: choose ${freq.daysPerWeek} day${freq.daysPerWeek === 1 ? '' : 's'} of the week.`);
      break;
    case 'unrecognized':
      if (!times.length) add('times', 'Choose at least one reminder time.');
      break;
    default:
      break;
  }
  return issues;
}

// ----- Slot maths (all instants are UTC Dates; days are ISO dates in the schedule's zone) -----

const utcDay = (iso) => DateTime.fromISO(iso, { zone: 'UTC' });
export const addDays = (iso, n) => utcDay(iso).plus({ days: n }).toISODate();
export const localDay = (date, zone) => DateTime.fromJSDate(date, { zone }).toISODate();

/** Last day of a course that starts on startDate and lasts durationDays (inclusive). */
export function courseEndDate(startDate, durationDays) {
  return durationDays ? addDays(startDate, durationDays - 1) : null;
}

export function isDoseDay(s, day) {
  if (day < s.startDate) return false;
  if (s.endDate && day > s.endDate) return false;
  if (s.weekdays?.length) return s.weekdays.includes(utcDay(day).weekday);
  const diff = Math.round(utcDay(day).diff(utcDay(s.startDate), 'days').days);
  return diff % (s.everyDays || 1) === 0;
}

/** The dose instants on one local day (empty when it is not a dose day). */
export function slotsOnDay(s, day) {
  if (s.mode !== 'scheduled' || !isDoseDay(s, day)) return [];
  return [...s.times].sort().map((t) => DateTime.fromISO(`${day}T${t}`, { zone: s.timezone }).toJSDate());
}

/** The first dose instant strictly after `after`, or null when the course has ended. */
export function nextDoseAfter(s, after) {
  if (s.mode !== 'scheduled' || !s.times?.length) return null;
  let day = localDay(after, s.timezone);
  if (day < s.startDate) day = s.startDate;
  for (let i = 0; i < 800; i += 1) {
    if (s.endDate && day > s.endDate) return null;
    const slot = slotsOnDay(s, day).find((d) => d > after);
    if (slot) return slot;
    day = addDays(day, 1);
  }
  return null;
}

/** Dose instants with from < slot <= to (at most `max`, the latest kept). */
export function slotsBetween(s, from, to, max = 100) {
  const out = [];
  let cursor = from;
  for (let i = 0; i < 10_000; i += 1) {
    const next = nextDoseAfter(s, cursor);
    if (!next || next > to) break;
    out.push(next);
    cursor = next;
  }
  return out.slice(-max);
}

/** True when `instant` is exactly one of the schedule's dose times. */
export function isSlot(s, instant) {
  const t = instant.getTime();
  return slotsOnDay(s, localDay(instant, s.timezone)).some((d) => d.getTime() === t);
}

/** "08:00" style local time of an instant. */
export const localTime = (date, zone) => DateTime.fromJSDate(date, { zone }).toFormat('HH:mm');
