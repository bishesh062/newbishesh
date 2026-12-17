import { z } from 'zod';
import { isoDate, isoDateUpToToday, moneyToMinor, objectId, paginationQuery, text, todayInDefaultZone } from '../../common/validation.js';
import { BUDGET_PERIODS, CATEGORY_KEYS } from './expense.model.js';

export const todayInNepal = todayInDefaultZone;

const expenseDate = isoDateUpToToday('The date cannot be in the future')
  .refine((d) => d >= new Date('2000-01-01T00:00:00Z'), 'Enter a date from the year 2000 onwards');

const amount = moneyToMinor.refine((minor) => minor >= 1, 'Enter an amount greater than zero');
const category = z.enum(CATEGORY_KEYS, { error: 'Choose a category' });

// Links to the patient's own records; null (or leaving it out on update) removes the link.
const links = {
  appointmentId: objectId.nullable().optional(),
  prescriptionId: objectId.nullable().optional(),
  medicineId: objectId.nullable().optional(),
};

export const idParams = z.object({ id: objectId });

/**
 * A new expense. With `pharmacyOrderId` (a dispensed order of the patient's), the category, amount,
 * date and provider are taken from the order unless given.
 */
export const createExpenseSchema = z
  .object({
    category: category.optional(),
    amount: amount.optional(),
    date: expenseDate.optional(),
    description: text(500).optional(),
    providerName: text(160).optional(),
    ...links,
    pharmacyOrderId: objectId.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.pharmacyOrderId) return;
    if (!v.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose a category' });
    if (v.amount == null) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter the amount' });
    if (!v.date) ctx.addIssue({ code: 'custom', path: ['date'], message: 'Enter the date' });
  });

/** PUT replaces the editable fields: anything optional that is left out is cleared. */
export const updateExpenseSchema = z.object({
  category,
  amount,
  date: expenseDate,
  description: text(500).optional(),
  providerName: text(160).optional(),
  ...links,
});

const range = { from: isoDate.optional(), to: isoDate.optional() };
const rangeOrdered = (v) => !v.from || !v.to || v.from <= v.to;
const rangeMessage = { message: 'The start date must be on or before the end date', path: ['from'] };

export const listQuery = paginationQuery
  .extend({
    ...range,
    category: z.enum(CATEGORY_KEYS).optional(),
    q: z.string().trim().max(100).optional(),
    pharmacyOrder: objectId.optional(),
  })
  .refine(rangeOrdered, rangeMessage);

export const exportQuery = z
  .object({ format: z.enum(['csv', 'pdf']), ...range, category: z.enum(CATEGORY_KEYS).optional() })
  .refine(rangeOrdered, rangeMessage);

export const reportQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });

export const budgetsSchema = z
  .object({
    budgets: z
      .array(
        z.object({
          category: z.enum(CATEGORY_KEYS).nullable().default(null),
          period: z.enum(BUDGET_PERIODS).default('monthly'),
          limit: moneyToMinor.refine((minor) => minor >= 100, 'Set a limit of at least Rs 1'),
        }),
      )
      .max(20, 'At most 20 budgets'),
  })
  .superRefine((v, ctx) => {
    const seen = new Set();
    v.budgets.forEach((b, i) => {
      const key = `${b.category ?? 'all'}:${b.period}`;
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['budgets', i, 'category'], message: 'There is already a budget for this category and period' });
      seen.add(key);
    });
  });
