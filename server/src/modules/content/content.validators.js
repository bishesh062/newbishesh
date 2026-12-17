import { z } from 'zod';
import { isoDateUpToToday, objectId, paginationQuery, requiredText, text, webUrl } from '../../common/validation.js';
import { ARTICLE_STATUSES, AUDIENCE_KEYS, TOPIC_KEYS } from './healthArticle.model.js';

const notFuture = (label) => isoDateUpToToday(`${label} cannot be in the future`);
const blankToUndefined = (schema) => z.union([z.literal('').transform(() => undefined), schema]).optional();

const section = z.object({
  heading: text(120).optional(),
  body: requiredText(4000, 'Section text'),
});

const source = z
  .object({
    name: requiredText(160, 'Source name'),
    url: blankToUndefined(webUrl()),
    reference: text(300).optional(),
    date: blankToUndefined(notFuture('The source date')),
    dateType: z.enum(['published', 'reviewed', 'updated']).default('published'),
  })
  .refine((s) => s.url || s.reference, { message: 'Give a web address or a reference for this source', path: ['url'] });

export const articleSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'At least 3 characters')
    .max(80, 'At most 80 characters')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens, e.g. safe-drinking-water'),
  language: z.enum(['en', 'ne']).default('en'),
  title: requiredText(140, 'Title'),
  summary: requiredText(400, 'Summary'),
  topic: z.enum(TOPIC_KEYS),
  tags: z
    .array(z.string().trim().toLowerCase().min(2, 'Tags need at least 2 characters').max(40))
    .max(10)
    .default([])
    .transform((t) => [...new Set(t)]),
  audience: z.array(z.enum(AUDIENCE_KEYS)).min(1, 'Choose at least one audience').max(AUDIENCE_KEYS.length),
  sections: z.array(section).min(1, 'Add at least one section').max(12),
  warnings: z.array(requiredText(300, 'Warning')).max(10).default([]),
  seekCare: z.array(requiredText(300, 'This item')).max(15).default([]),
  sources: z.array(source).max(10).default([]),
  lastVerifiedOn: blankToUndefined(notFuture('The verification date')),
});

export const reviewSchema = z.object({
  outcome: z.enum(['approved', 'changes_requested']),
  reviewerName: requiredText(120, 'Reviewer name'),
  reviewerQualification: requiredText(160, 'Qualification'),
  reviewerRegistration: requiredText(80, 'Registration number'),
  reviewedOn: notFuture('The review date'),
  notes: text(2000).optional(),
});

const confirm = (message) => z.literal(true, { error: message });
export const publishSchema = z.object({
  confirmSupportedBySources: confirm('Confirm that the text is supported by the cited sources.'),
  confirmNoUnsupportedTreatments: confirm('Confirm that it promotes no unverified remedies, dangerous practices or unsupported treatments.'),
  confirmHomeCareDistinguished: confirm('Confirm that home care is presented as support, not treatment, and says when to get medical help.'),
});

export const archiveSchema = z.object({ reason: requiredText(300, 'Reason') });
export const verifiedSchema = z.object({ verifiedOn: notFuture('The verification date') });

export const publicListQuery = paginationQuery.extend({
  topic: z.enum(TOPIC_KEYS).optional(),
  audience: z.enum(AUDIENCE_KEYS).optional(),
  language: z.enum(['en', 'ne']).optional(),
  q: z.string().trim().max(80).optional(),
});

export const adminListQuery = paginationQuery.extend({
  status: z.enum(ARTICLE_STATUSES.filter((s) => s !== 'superseded')).optional(),
  topic: z.enum(TOPIC_KEYS).optional(),
  q: z.string().trim().max(80).optional(),
});

export const idParams = z.object({ id: objectId });
export const slugParams = z.object({ slug: z.string().trim().toLowerCase().max(80) });
