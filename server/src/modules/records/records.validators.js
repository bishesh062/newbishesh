import { z } from 'zod';
import { isoDateUpToToday, requiredText, text } from '../../common/validation.js';
import { RECORD_TYPES } from './medicalRecord.model.js';

const fields = {
  title: requiredText(160, 'Title'),
  recordType: z.enum(RECORD_TYPES).default('other'),
  recordDate: isoDateUpToToday('The date cannot be in the future').optional(),
  providerName: text(160).optional(),
  notes: text(1000).optional(),
};

// Multipart forms send every field as a string; '' means "not given".
const emptyToUndefined = (schema) => z.preprocess((v) => (v === '' ? undefined : v), schema);

export const createRecordSchema = z.object({
  title: fields.title,
  recordType: emptyToUndefined(fields.recordType),
  recordDate: emptyToUndefined(fields.recordDate),
  providerName: fields.providerName,
  notes: fields.notes,
});

export const updateRecordSchema = z.object({
  title: fields.title.optional(),
  recordType: z.enum(RECORD_TYPES).optional(),
  recordDate: emptyToUndefined(fields.recordDate),
  providerName: fields.providerName,
  notes: fields.notes,
});

export const listRecordsQuery = z.object({ recordType: z.enum(RECORD_TYPES).optional() });
