/**
 * Deterministic symptom triage. Danger signs are checked first and short-circuit everything
 * else, so emergency guidance never waits on anything. The output is an urgency level, the
 * reasons for it, and what kind of care to seek — never a diagnosis or a medicine.
 */
import {
  DISCLAIMER,
  GENERAL_WARNING_SIGNS,
  LEVELS,
  MEDICINE_NOTE,
  RED_FLAGS,
  RULES,
  RULESET_VERSION,
  SELF_CARE_TIPS,
  SYMPTOMS,
  SYSTEM_SPECIALIZATIONS,
} from './ruleset.js';
import { extractFindings } from './textMatcher.js';

const SYMPTOM_BY_ID = new Map(SYMPTOMS.map((s) => [s.id, s]));
const RED_FLAG_BY_ID = new Map(RED_FLAGS.map((f) => [f.id, f]));
export const SYMPTOM_IDS = [...SYMPTOM_BY_ID.keys()];
export const RED_FLAG_IDS = [...RED_FLAG_BY_ID.keys()];

export const LEVEL_INFO = {
  emergency: {
    label: 'Emergency',
    headline: 'Get emergency help now',
    advice: [
      'Contact emergency services or go to the nearest hospital emergency department immediately.',
      'If possible, do not go alone, and do not drive yourself.',
      'Do not wait for an online appointment or for the symptoms to improve.',
    ],
  },
  urgent: {
    label: 'See a doctor today',
    headline: 'See a doctor today',
    advice: ['Visit a hospital or clinic today, within the next few hours.', 'If you get worse, or notice any of the warning signs below, go to an emergency department.'],
  },
  soon: {
    label: 'See a doctor soon',
    headline: 'Book an appointment with a doctor',
    advice: ['See a doctor within the next 1–3 days.', 'Seek care sooner if you get worse or notice any of the warning signs below.'],
  },
  self_care: {
    label: 'Self-care',
    headline: 'Self-care may be enough for now',
    advice: ['Look after yourself at home and watch how your symptoms change.', 'See a doctor if you are not improving after a few days, or sooner if you are worried.'],
  },
};

const rank = (level) => LEVELS.indexOf(level);
const mostUrgent = (levels) => levels.reduce((best, l) => (rank(l) < rank(best) ? l : best), 'self_care');
/** One step more urgent, but never to "emergency" — only danger signs and emergency rules do that. */
const bump = (level) => (level === 'emergency' ? level : LEVELS[Math.max(1, rank(level) - 1)]);

function ruleMatches(when, ctx) {
  if (when.all && !when.all.every((id) => ctx.symptoms.has(id))) return false;
  if (when.any && !when.any.some((id) => ctx.symptoms.has(id))) return false;
  if (when.minDays != null && !(ctx.durationDays != null && ctx.durationDays >= when.minDays)) return false;
  if (when.maxDays != null && !(ctx.durationDays != null && ctx.durationDays <= when.maxDays)) return false;
  if (when.minAgeMonths != null && !(ctx.ageMonths != null && ctx.ageMonths >= when.minAgeMonths)) return false;
  if (when.maxAgeMonths != null && !(ctx.ageMonths != null && ctx.ageMonths <= when.maxAgeMonths)) return false;
  if (when.severity && !when.severity.includes(ctx.severity)) return false;
  if (when.pregnant && !ctx.pregnant) return false;
  return true;
}

function suggestSpecializations(level, symptomIds, ctx) {
  if (level === 'emergency') return ['Emergency Medicine'];
  const list = [];
  if (ctx.pregnant) list.push('Obstetrics and Gynecology');
  if (ctx.ageMonths != null && ctx.ageMonths < 15 * 12) list.push('Pediatrics');
  for (const id of symptomIds) for (const s of SYSTEM_SPECIALIZATIONS[SYMPTOM_BY_ID.get(id)?.system] ?? []) list.push(s);
  if (!list.length) list.push('General Practice');
  const unique = [...new Set(list)];
  // Children: a paediatrician replaces the general (adult) practitioner suggestions.
  const ADULT_GENERALISTS = ['General Practice', 'Internal Medicine'];
  return (unique.includes('Pediatrics') ? unique.filter((s) => !ADULT_GENERALISTS.includes(s)) : unique).slice(0, 3);
}

/**
 * @param input { symptoms: string[], redFlags: string[], freeText?, ageYears, ageMonths?, sex?, pregnant?, durationDays?, severity? }
 * @param options { clinicallyReviewed: boolean }
 */
export function evaluate(input, { clinicallyReviewed = false } = {}) {
  const selected = new Set(input.symptoms ?? []);
  const sources = new Map([...selected].map((id) => [id, 'selected']));
  const flags = new Map((input.redFlags ?? []).map((id) => [id, { source: 'answered' }]));
  let negated = [];
  let negatedFlags = [];

  if (input.freeText) {
    const found = extractFindings(input.freeText);
    for (const s of found.symptoms) if (!sources.has(s.id)) sources.set(s.id, 'text');
    for (const f of found.redFlags) if (!flags.has(f.id)) flags.set(f.id, { source: 'text', matched: f.matched });
    negated = found.negated.filter((n) => !sources.has(n.id));
    negatedFlags = found.negatedRedFlags.filter((f) => !flags.has(f.id));
  }
  const symptomIds = [...sources.keys()];
  const ctx = {
    symptoms: new Set(symptomIds),
    ageMonths: input.ageYears != null ? input.ageYears * 12 + (input.ageMonths ?? 0) : null,
    durationDays: input.durationDays ?? null,
    severity: input.severity ?? null,
    pregnant: Boolean(input.pregnant),
  };

  const matchedSymptoms = symptomIds.map((id) => ({ id, label: SYMPTOM_BY_ID.get(id).label, source: sources.get(id) }));
  const ruleSet = { version: RULESET_VERSION, status: clinicallyReviewed ? 'reviewed' : 'draft', clinicallyReviewed };
  const base = { matchedSymptoms, negatedSymptoms: negated.map(({ id, label }) => ({ id, label })),
    negatedDangerSigns: negatedFlags.map(({ id, question, matched }) => ({ id, question, matched })),
    ruleSet, disclaimer: DISCLAIMER };

  // 1. Danger signs first: nothing else is evaluated.
  if (flags.size) {
    const redFlags = [...flags.entries()].map(([id, meta]) => ({ id, question: RED_FLAG_BY_ID.get(id).question, advice: RED_FLAG_BY_ID.get(id).advice, source: meta.source, matched: meta.matched ?? null }));
    return {
      ...base,
      level: 'emergency',
      ...LEVEL_INFO.emergency,
      redFlags,
      reasons: redFlags.map((f) => ({ ruleId: `red_flag:${f.id}`, text: f.source === 'text' ? `Your description mentions "${f.matched}". If this is happening now, it needs emergency care.` : 'You reported a danger sign that needs emergency care.' })),
      firstAid: redFlags.map((f) => f.advice),
      suggestedSpecializations: ['Emergency Medicine'],
      watchFor: [],
      selfCare: [],
    };
  }

  // 2. Rules.
  const matchedRules = RULES.filter((r) => ruleMatches(r.when, ctx));
  let level = matchedRules.length ? mostUrgent(matchedRules.map((r) => r.level)) : 'soon';
  const reasons = matchedRules.filter((r) => r.level === level).map((r) => ({ ruleId: r.id, text: r.reason }));
  if (!matchedRules.length) {
    reasons.push({ ruleId: 'no_specific_rule', text: 'We could not match these symptoms to specific guidance, so we suggest seeing a doctor.' });
  }

  // 3. Modifiers that make care more urgent (never less).
  const adjust = (condition, ruleId, text, fn) => {
    if (!condition) return;
    const next = fn(level);
    if (next !== level) {
      level = next;
      reasons.push({ ruleId, text });
    }
  };
  adjust(ctx.severity === 'severe', 'severe_symptoms', 'You described your symptoms as severe.', bump);
  adjust(ctx.ageMonths != null && ctx.ageMonths < 12, 'infant', 'Babies under one year should be seen by a doctor sooner.', bump);
  adjust(ctx.ageMonths != null && ctx.ageMonths >= 75 * 12, 'older_adult', 'Older adults should have new symptoms checked by a doctor.', (l) => (l === 'self_care' ? 'soon' : l));
  adjust(ctx.pregnant, 'pregnancy', 'During pregnancy, check with a doctor or midwife before treating symptoms yourself.', (l) => (l === 'self_care' ? 'soon' : l));
  adjust(ctx.durationDays != null && ctx.durationDays >= 14, 'long_duration', 'Symptoms lasting two weeks or more should be checked by a doctor.', (l) => (l === 'self_care' ? 'soon' : l));

  const selfCare = level === 'self_care' || level === 'soon' ? [...new Set(symptomIds.map((id) => SELF_CARE_TIPS[id]).filter(Boolean))] : [];
  return {
    ...base,
    level,
    ...LEVEL_INFO[level],
    redFlags: [],
    reasons,
    firstAid: [],
    selfCare: selfCare.length ? [...selfCare, MEDICINE_NOTE] : [],
    suggestedSpecializations: suggestSpecializations(level, symptomIds, ctx),
    watchFor: GENERAL_WARNING_SIGNS,
  };
}
