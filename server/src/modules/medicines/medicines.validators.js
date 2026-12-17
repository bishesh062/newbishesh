import { z } from 'zod';
import { isoDate, objectId, paginationQuery, requiredText, text, webUrl } from '../../common/validation.js';
import { MEDICINE_FORMS, MEDICINE_ROUTES, MEDICINE_STATUSES } from './medicine.model.js';

const sourceInput = z.object({
  name: requiredText(200, 'Source name'),
  url: z.union([z.literal('').transform(() => undefined), webUrl('Enter a full web address (https://…)')]).optional(),
  publishedOrReviewedAt: z.union([z.literal('').transform(() => undefined), isoDate]).optional(),
  accessedAt: z.union([z.literal('').transform(() => undefined), isoDate]).optional(),
});

const brandNames = z.array(z.string().trim().min(1).max(120)).max(20);

export const idParams = z.object({ id: objectId });

export const createMedicineSchema = z.object({
  genericName: requiredText(160, 'Generic name'),
  brandNames: brandNames.default([]),
  strength: text(80).optional(),
  form: z.enum(MEDICINE_FORMS),
  route: z.enum(MEDICINE_ROUTES).default('oral'),
  category: text(120).optional(),
  requiresPrescription: z.boolean().default(true),
  controlled: z.boolean().default(false),
  description: text(2000).optional(),
  sources: z.array(sourceInput).max(10).default([]),
  status: z.enum(['draft', 'published']).default('draft'),
});

// No defaults here: a field that is not sent is left unchanged.
export const updateMedicineSchema = z
  .object({
    genericName: requiredText(160, 'Generic name').optional(),
    brandNames: brandNames.optional(),
    strength: text(80).optional(),
    form: z.enum(MEDICINE_FORMS).optional(),
    route: z.enum(MEDICINE_ROUTES).optional(),
    category: text(120).optional(),
    requiresPrescription: z.boolean().optional(),
    controlled: z.boolean().optional(),
    description: text(2000).optional(),
    sources: z.array(sourceInput).max(10).optional(),
    status: z.enum(MEDICINE_STATUSES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const searchQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  form: z.enum(MEDICINE_FORMS).optional(),
  prescription: z.enum(['otc', 'rx']).optional(),
});

export const adminListQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(MEDICINE_STATUSES).optional(),
  suggested: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

export const availabilityQuery = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(1).max(200).default(25),
  district: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

export const suggestMedicineSchema = z.object({
  genericName: requiredText(160, 'Generic name'),
  strength: text(80).optional(),
  form: z.enum(MEDICINE_FORMS),
  brandName: text(120).optional(),
  note: text(500).optional(),
});
