import { z } from 'zod';
import { isoDateTime, objectId, paginationQuery, text, timeOfDay } from '../../common/validation.js';
import { DOSE_STATUSES, GRACE_MINUTES } from './medication.model.js';
import { MAX_TIMES_PER_DAY } from './schedule.js';

/** A calendar day kept as the string "YYYY-MM-DD" (a local date, not an instant). */
export const dayString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'Enter a real calendar date');

const reminders = z.object({
  enabled: z.boolean().default(true),
  push: z.boolean().default(true),
  email: z.boolean().default(false),
  missedDoseAlert: z.boolean().default(true),
  graceMinutes: z
    .number()
    .refine((n) => GRACE_MINUTES.includes(n), `Choose one of ${GRACE_MINUTES.join(', ')} minutes`)
    .default(60),
});

const timing = {
  times: z.array(timeOfDay).max(MAX_TIMES_PER_DAY, `At most ${MAX_TIMES_PER_DAY} reminder times a day`).default([]),
  everyDays: z.number().int().min(1).max(30).default(1),
  weekdays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .default([])
    .refine((w) => new Set(w).size === w.length, 'Each day can be chosen once')
    .transform((w) => [...w].sort((a, b) => a - b)),
  startDate: dayString.optional(),
  reminders: reminders.prefault({}),
  confirmInstructions: z.literal(true, { error: 'Confirm that these reminders follow your prescription.' }),
};

export const createScheduleSchema = z.object({
  prescriptionId: objectId,
  itemIndex: z.number().int().min(0).max(19),
  ...timing,
  replaces: objectId.optional(),
});

export const updateScheduleSchema = z.object(timing);

export const recordDoseSchema = z.object({
  scheduledFor: isoDateTime.optional(),
  status: z.enum(['taken', 'skipped']),
  takenAt: isoDateTime.optional(),
  note: text(300).optional(),
});

export const historyQuery = paginationQuery.extend({
  scheduleId: objectId.optional(),
  status: z.enum(DOSE_STATUSES).optional(),
  from: dayString.optional(),
  to: dayString.optional(),
});

export const idParams = z.object({ id: objectId });
export const doseParams = z.object({ doseId: objectId });
