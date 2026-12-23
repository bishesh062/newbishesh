import { describe, expect, it } from 'vitest';
import { evaluate, SYMPTOM_IDS } from '../../src/modules/symptoms/engine.js';
import { extractFindings } from '../../src/modules/symptoms/textMatcher.js';
import { RED_FLAGS, RULES, SYMPTOMS, SYSTEM_SPECIALIZATIONS } from '../../src/modules/symptoms/ruleset.js';
import { DEFAULT_SPECIALIZATIONS as SPECIALIZATIONS } from '../../src/modules/specializations/defaults.js';

const adult = { ageYears: 30, durationDays: 1 };

describe('symptom engine — medical safety', () => {
  it('returns emergency for any answered danger sign, before evaluating anything else', () => {
    for (const flag of RED_FLAGS) {
      const r = evaluate({ ...adult, symptoms: ['runny_nose'], redFlags: [flag.id] });
      expect(r.level).toBe('emergency');
      expect(r.firstAid).toContain(flag.advice);
      expect(r.suggestedSpecializations).toEqual(['Emergency Medicine']);
    }
  });

  it('treats danger signs found in free text as emergencies, but respects negation', () => {
    expect(evaluate({ ...adult, freeText: 'I have crushing chest pain' }).level).toBe('emergency');
    expect(evaluate({ ...adult, freeText: 'My child was bitten by a snake' }).level).toBe('emergency');
    expect(evaluate({ ...adult, freeText: 'मलाई छाती दुख्यो' }).level).toBe('emergency');
    const negated = evaluate({ ...adult, freeText: 'No chest pain, just a runny nose', durationDays: 2 });
    expect(negated.level).toBe('self_care');
    expect(negated.redFlags).toEqual([]);
    // ...but the ignored danger sign is shown back in the person's own words, so a misreading can be caught.
    expect(negated.negatedDangerSigns).toEqual([expect.objectContaining({ id: 'chest_pain', matched: 'chest pain' })]);
  });

  it('escalates emergency combinations and vulnerable groups', () => {
    expect(evaluate({ symptoms: ['fever'], ageYears: 0, ageMonths: 1, durationDays: 0 }).level).toBe('emergency');
    expect(evaluate({ ...adult, symptoms: ['fever', 'stiff_neck'] }).level).toBe('emergency');
    expect(evaluate({ ...adult, symptoms: ['abdominal_pain'], pregnant: true }).level).toBe('emergency');
    expect(evaluate({ ...adult, symptoms: ['shortness_of_breath'], severity: 'severe' }).level).toBe('emergency');
    expect(evaluate({ symptoms: ['fever'], ageYears: 70, durationDays: 1 }).level).toBe('urgent');
    expect(evaluate({ ...adult, symptoms: ['fever'], durationDays: 4 }).level).toBe('urgent');
  });

  it('never lowers urgency, and modifiers never create an emergency on their own', () => {
    const r = evaluate({ ...adult, symptoms: ['runny_nose'], severity: 'severe' });
    expect(r.level).toBe('soon');
    expect(evaluate({ ...adult, symptoms: ['headache'], severity: 'severe' }).level).toBe('urgent');
    expect(evaluate({ symptoms: ['runny_nose'], ageYears: 0, ageMonths: 6, durationDays: 1, severity: 'severe' }).level).toBe('urgent');
  });

  it('suggests a doctor when no specific rule matches', () => {
    const r = evaluate({ ...adult, symptoms: ['dizziness'] });
    expect(r.level).toBe('soon');
    expect(r.reasons[0].ruleId).toBe('no_specific_rule');
  });

  it('gives guidance, not diagnoses or medicines', () => {
    const r = evaluate({ ...adult, symptoms: ['cough', 'fever'], durationDays: 2 });
    expect(r).not.toHaveProperty('diagnosis');
    expect(r.disclaimer).toMatch(/not a diagnosis/i);
    expect(r.ruleSet).toMatchObject({ status: 'draft', clinicallyReviewed: false });
    const text = JSON.stringify(r).toLowerCase();
    for (const word of ['paracetamol', 'ibuprofen', 'antibiotic', 'amoxicillin', 'mg ']) expect(text).not.toContain(word);
  });

  it('marks results as reviewed only when told a review exists', () => {
    expect(evaluate({ ...adult, symptoms: ['cough'] }, { clinicallyReviewed: true }).ruleSet).toMatchObject({ status: 'reviewed', clinicallyReviewed: true });
  });

  it('suggests paediatrics instead of adult generalists for children', () => {
    const r = evaluate({ symptoms: ['fever'], ageYears: 0, ageMonths: 8, durationDays: 0 });
    expect(r.suggestedSpecializations[0]).toBe('Pediatrics');
    expect(r.suggestedSpecializations).not.toContain('Internal Medicine');
  });
});

describe('text matcher', () => {
  it('understands English, romanised and Devanagari Nepali, with negation', () => {
    const found = extractFindings('Jwaro aayo ra khoki lageko chha, tara tauko dukhne chaina');
    expect(found.symptoms.map((s) => s.id).sort()).toEqual(['cough', 'fever']);
    expect(found.negated.map((s) => s.id)).toEqual(['headache']);
    const dev = extractFindings('ज्वरो छ, पखाला लागेको छ');
    expect(dev.symptoms.map((s) => s.id).sort()).toEqual(['diarrhoea', 'fever']);
    const scoped = extractFindings('no fever or cough but loose motions');
    expect(scoped.symptoms.map((s) => s.id)).toEqual(['diarrhoea']);
    expect(scoped.negated.map((s) => s.id).sort()).toEqual(['cough', 'fever']);
  });

  it('matches inflected Nepali words by stem, so tense or case endings do not hide danger signs', () => {
    const ids = (t) => {
      const f = extractFindings(t);
      return { flags: f.redFlags.map((x) => x.id), symptoms: f.symptoms.map((x) => x.id).sort(), negated: f.negated.map((x) => x.id) };
    };
    // Present tense, perfect tense and locative case ("in the chest") all count as chest pain.
    expect(ids('छाती दुख्छ र सास फेर्न गाह्रो छ')).toEqual({ flags: ['chest_pain'], symptoms: ['shortness_of_breath'], negated: [] });
    expect(ids('छातीमा दुखेको छ').flags).toEqual(['chest_pain']);
    expect(ids('chhati dukhchha').flags).toEqual(['chest_pain']);
    expect(ids('सर्पले टोक्यो').flags).toEqual(['poisoning']);
    expect(evaluate({ ageYears: 60, freeText: 'छाती दुख्छ र सास फेर्न गाह्रो छ' }).level).toBe('emergency');
    // Negative verb forms ("doesn't hurt", "didn't hurt") are negations, not positive mentions.
    expect(ids('छाती दुख्दैन, टाउको दुख्छ')).toEqual({ flags: [], symptoms: ['headache'], negated: [] });
    expect(ids('chhati dukhena tara pet dukhyo')).toEqual({ flags: [], symptoms: ['abdominal_pain'], negated: [] });
    expect(ids('tauko dukhdaina').negated).toEqual(['headache']);
    expect(ids('jworo ra khoki chha tara sas pherna garo chhaina')).toEqual({ flags: [], symptoms: ['cough', 'fever'], negated: ['shortness_of_breath'] });
    // A stem only matches as part of its whole phrase.
    expect(ids('petrol smell and a headache').symptoms).toEqual(['headache']);
  });
});

describe('rule set integrity', () => {
  it('only references known symptoms, levels and directory specialisations', () => {
    const ids = new Set(SYMPTOM_IDS);
    for (const rule of RULES) {
      for (const id of [...(rule.when.all ?? []), ...(rule.when.any ?? [])]) expect(ids.has(id), `${rule.id}: ${id}`).toBe(true);
      expect(['emergency', 'urgent', 'soon', 'self_care']).toContain(rule.level);
      expect(rule.reason.length).toBeGreaterThan(10);
    }
    for (const list of Object.values(SYSTEM_SPECIALIZATIONS)) for (const s of list) expect(SPECIALIZATIONS).toContain(s);
    for (const s of SYMPTOMS) expect(SYSTEM_SPECIALIZATIONS[s.system], s.id).toBeDefined();
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
  });
});
