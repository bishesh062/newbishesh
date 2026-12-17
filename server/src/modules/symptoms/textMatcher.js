/**
 * Finds symptoms and danger signs in a short free-text description, entirely on this server
 * (no external AI service). Phrase matching with simple negation handling:
 *   "no fever", "not vomiting", "without cough"   -> negated (cue before)
 *   "jwaro chaina", "ज्वरो छैन"                    -> negated (Nepali cue after)
 *   "no fever but cough"                          -> fever negated, cough present
 * Nepali verbs inflect heavily (दुख्यो, दुख्छ, दुखेको, दुख्ने…), so a keyword word may end in
 * "*" to match by stem: "छाती* दुख*" matches "छातीमा दुख्छ". A stem match whose ending is a
 * negative verb form (दुख्दैन "doesn't hurt", dukhena "didn't hurt") counts as negated.
 * Results are shown to the person for confirmation; they are never used to diagnose.
 */
import { RED_FLAGS, SYMPTOMS } from './ruleset.js';

const SCOPE_BREAK = new Set(['|', 'but', 'however', 'although', 'though', 'except', 'yet', 'tara', 'तर']);
const NEGATE_BEFORE = new Set(['no', 'not', 'without', 'never', 'denies', 'deny', 'nor', 'dont', "don't", 'doesnt', "doesn't", 'didnt', "didn't", 'isnt', "isn't", 'havent', "haven't", 'hasnt', "hasn't", 'aren\'t', 'arent', 'na', 'nahi']);
const NEGATE_AFTER = new Set(['chaina', 'chhaina', 'xaina', 'chhain', 'bhayena', 'chhaina.', 'छैन', 'भएन', 'छैनन्']);
// Endings that make a Nepali verb negative, checked only on the part of a word after a "*" stem.
const NEGATIVE_ENDINGS = ['दैन', 'दैनन्', 'दिन', 'ेन', 'ेनन्', 'daina', 'dainan', 'dain', 'deina', 'dina', 'ena', 'enan'];
const LOOK_BEHIND = 4;
const LOOK_AHEAD = 2;

export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/[.!?;:।॥\n\r]+/g, ' | ')
    .replace(/[^\p{L}\p{M}\p{N}'|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const tokenize = (text) => (text ? normalizeText(text).split(' ') : []);

/** Splits a keyword into word patterns; a word ending in "*" matches any word starting with it. */
function compilePhrase(phrase) {
  const patterns = [];
  for (const word of String(phrase).trim().split(/\s+/)) {
    const stem = word.endsWith('*');
    const parts = tokenize(stem ? word.slice(0, -1) : word).filter((t) => t && t !== '|');
    parts.forEach((text, i) => patterns.push({ text, stem: stem && i === parts.length - 1 }));
  }
  return patterns;
}

function compilePhrases(entries, getPhrases) {
  const list = [];
  for (const entry of entries) for (const phrase of getPhrases(entry)) list.push({ entry, phrase, tokens: compilePhrase(phrase) });
  // Longer phrases first so "chest pain" wins over "pain".
  return list.sort((a, b) => b.tokens.length - a.tokens.length);
}

/** @returns {null | { negative: boolean }} null when the word does not match the pattern. */
function matchWord(word, pattern) {
  if (!pattern.stem) return word === pattern.text ? { negative: false } : null;
  if (!word.startsWith(pattern.text)) return null;
  const ending = word.slice(pattern.text.length);
  return { negative: ending.length > 0 && NEGATIVE_ENDINGS.some((e) => ending.endsWith(e)) };
}

const SYMPTOM_PHRASES = compilePhrases(SYMPTOMS, (s) => [s.label, ...s.synonyms]);
const RED_FLAG_PHRASES = compilePhrases(RED_FLAGS, (f) => f.keywords);

function isNegated(tokens, start, end) {
  for (let i = start - 1; i >= Math.max(0, start - LOOK_BEHIND); i -= 1) {
    if (SCOPE_BREAK.has(tokens[i])) break;
    if (NEGATE_BEFORE.has(tokens[i])) return true;
  }
  for (let i = end; i < Math.min(tokens.length, end + LOOK_AHEAD); i += 1) {
    if (SCOPE_BREAK.has(tokens[i])) break;
    if (NEGATE_AFTER.has(tokens[i])) return true;
  }
  return false;
}

function findAll(tokens, phrases) {
  const used = new Array(tokens.length).fill(false);
  const found = new Map(); // id -> { entry, matched, negated }
  for (const { entry, phrase, tokens: p } of phrases) {
    if (!p.length) continue;
    for (let i = 0; i + p.length <= tokens.length; i += 1) {
      let ok = true;
      let inflectedNegative = false;
      for (let j = 0; j < p.length; j += 1) {
        const m = used[i + j] ? null : matchWord(tokens[i + j], p[j]);
        if (!m) {
          ok = false;
          break;
        }
        if (m.negative) inflectedNegative = true;
      }
      if (!ok) continue;
      for (let j = 0; j < p.length; j += 1) used[i + j] = true;
      const negated = inflectedNegative || isNegated(tokens, i, i + p.length);
      const previous = found.get(entry.id);
      // A positive mention anywhere wins over a negated one ("no fever yesterday, fever today").
      if (!previous || (previous.negated && !negated)) found.set(entry.id, { entry, matched: phrase, negated });
    }
  }
  return [...found.values()];
}

/**
 * negatedRedFlags are danger signs the person wrote they do NOT have ("no chest pain"). They are
 * not counted, but are shown back with the person's own words so a misreading can be corrected.
 * @returns {{ symptoms: {id,label,matched}[], negated: {id,label,matched}[], redFlags: {id,question,matched}[], negatedRedFlags: {id,question,matched}[] }}
 */
export function extractFindings(text) {
  const tokens = tokenize(text).slice(0, 400);
  const allFlags = findAll(tokens, RED_FLAG_PHRASES);
  const flags = allFlags.filter((f) => !f.negated);
  const symptoms = findAll(tokens, SYMPTOM_PHRASES);
  return {
    symptoms: symptoms.filter((s) => !s.negated).map(({ entry, matched }) => ({ id: entry.id, label: entry.label, matched })),
    negated: symptoms.filter((s) => s.negated).map(({ entry, matched }) => ({ id: entry.id, label: entry.label, matched })),
    redFlags: flags.map(({ entry, matched }) => ({ id: entry.id, question: entry.question, matched })),
    negatedRedFlags: allFlags.filter((f) => f.negated).map(({ entry, matched }) => ({ id: entry.id, question: entry.question, matched })),
  };
}
