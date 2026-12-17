import { z } from 'zod';
import { objectId, paginationQuery, requiredText, text } from '../../common/validation.js';

const item = z
  .object({
    name: requiredText(160, 'Medicine name'),
    strength: text(60).optional(),
    form: text(40).optional(),
    dose: requiredText(80, 'Dose'),
    route: text(40).optional(),
    frequency: requiredText(80, 'Frequency'),
    durationDays: z.number().int().min(1).max(365).optional(),
    asNeeded: z.boolean().default(false),
    quantity: text(40).optional(),
    instructions: text(300).optional(),
  })
  .refine((i) => i.durationDays || i.asNeeded, { message: 'Give a duration, or mark the medicine as "when needed"', path: ['durationDays'] });

const attest = z.literal(true, { error: 'You must confirm the attestation to issue a prescription.' });

export const createPrescriptionSchema = z.object({
  items: z.array(item).min(1, 'Add at least one medicine').max(20),
  notes: text(1000).optional(),
  validDays: z.number().int().min(1).max(180).default(30),
  attest,
  acknowledgeWarnings: z.boolean().default(false),
});

export const amendPrescriptionSchema = createPrescriptionSchema.extend({ reason: requiredText(500, 'Reason for the change') });

export const revokeSchema = z.object({ reason: requiredText(500, 'Reason') });

export const idParams = z.object({ id: objectId });

export const listQuery = paginationQuery.extend({ status: z.enum(['active', 'revoked', 'all']).optional() });
