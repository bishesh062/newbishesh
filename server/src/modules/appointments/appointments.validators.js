import { z } from 'zod';
import { isoDateTime, objectId, paginationQuery, text } from '../../common/validation.js';
import { APPOINTMENT_STATUSES } from './appointment.model.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');

export const slotsQuery = z.object({ from: day.optional(), to: day.optional() });

export const bookSchema = z.object({
  practitionerProfileId: objectId,
  startAt: isoDateTime,
  mode: z.enum(['in_person', 'online']),
  reason: text(500).optional(),
  symptomAssessmentId: objectId.optional(),
  shareHealthInformation: z.boolean().default(false),
});

export const idParams = z.object({ id: objectId });

export const actionParams = z.object({
  id: objectId,
  action: z.enum(['confirm', 'cancel', 'complete', 'no-show']).transform((a) => a.replace('-', '_')),
});

export const actionBody = z.object({ reason: text(500).optional(), meetingDetails: text(500).optional() }).default({});

export const patientListQuery = paginationQuery.extend({ scope: z.enum(['upcoming', 'past']).default('upcoming') });

export const rangeListQuery = paginationQuery.extend({
  from: day.optional(),
  to: day.optional(),
  status: z.enum(APPOINTMENT_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
