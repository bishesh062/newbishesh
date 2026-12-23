import { z } from 'zod';
import { email, isoDateUpToToday, requiredText, text } from '../../common/validation.js';
import { SITE_PAGE_SLUGS } from './sitePage.model.js';

export const slugParams = z.object({ slug: z.enum(SITE_PAGE_SLUGS, { error: 'Unknown page' }) });
export const revisionParams = slugParams.extend({ version: z.coerce.number().int().min(1) });

export const draftSchema = z.object({
  title: requiredText(120, 'Title'),
  intro: text(400).optional(),
  body: requiredText(20_000, 'Page text'),
});

export const publishSchema = z.object({
  /** The published version the editor started from, so two editors cannot overwrite each other. */
  expectedVersion: z.number().int().min(1),
});

export const legalReviewSchema = z.object({
  reviewerName: requiredText(120, 'Reviewer'),
  reviewedOn: isoDateUpToToday(),
  notes: text(1000).optional(),
});

export const settingsSchema = z.object({
  contactEmail: z.union([email, z.literal('').transform(() => undefined)]).optional(),
  contactNote: text(500).optional(),
});
