import { z } from 'zod';
import { RED_FLAG_IDS, SYMPTOM_IDS } from './engine.js';
import { isoDateUpToToday, requiredText, text } from '../../common/validation.js';

export const extractSchema = z.object({ text: z.string().trim().min(1).max(1000) });

export const assessSchema = z
  .object({
    symptoms: z.array(z.enum(SYMPTOM_IDS)).max(30).default([]),
    redFlags: z.array(z.enum(RED_FLAG_IDS)).max(RED_FLAG_IDS.length).default([]),
    freeText: z.string().trim().max(1000).optional(),
    // Needed for every answer except an emergency: danger signs are never held back for it (the
    // service asks for the age when the answer is not an emergency).
    ageYears: z.number().int().min(0).max(120).optional(),
    ageMonths: z.number().int().min(0).max(11).optional(),
    sex: z.enum(['female', 'male', 'other']).optional(),
    pregnant: z.boolean().optional(),
    durationDays: z.number().int().min(0).max(3650).optional(),
    severity: z.enum(['mild', 'moderate', 'severe']).optional(),
    subject: z.enum(['self', 'other']).default('self'),
    save: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (!v.symptoms.length && !v.redFlags.length && !v.freeText) {
      ctx.addIssue({ code: 'custom', path: ['symptoms'], message: 'Choose at least one symptom or describe how you feel.' });
    }
    if (v.pregnant && v.sex === 'male') ctx.addIssue({ code: 'custom', path: ['pregnant'], message: 'Pregnancy cannot be selected with male sex.' });
  });

export const reviewSchema = z.object({
  outcome: z.enum(['approved', 'changes_requested']),
  reviewerName: requiredText(120, 'Reviewer name'),
  reviewerQualification: text(160).optional(),
  reviewerRegistration: requiredText(80, 'Registration number'),
  reviewedAt: isoDateUpToToday('The review date cannot be in the future'),
  notes: text(4000).optional(),
});
