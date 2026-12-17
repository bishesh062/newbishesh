import { z } from 'zod';
import { isoDate, moneyToMinor, objectId, paginationQuery, text } from '../../common/validation.js';
import { STOCK_UNITS } from './inventory.model.js';

const optionalDate = z.union([z.literal('').transform(() => undefined), isoDate]).optional();
const nullableDate = z.union([z.null(), z.literal('').transform(() => null), isoDate]).optional();
const price = z.union([z.null(), moneyToMinor]);
const startOfTodayUtc = () => new Date(new Date().toISOString().slice(0, 10));

export const orgParams = z.object({ orgId: objectId });
export const itemParams = z.object({ orgId: objectId, itemId: objectId });

export const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  filter: z.enum(['active', 'all', 'low', 'out', 'expiring', 'expired', 'inactive']).default('active'),
});

export const createItemSchema = z
  .object({
    medicineId: objectId,
    brandName: text(120).optional(),
    unit: z.enum(STOCK_UNITS).default('unit'),
    packSize: text(60).optional(),
    price: price.optional(),
    quantity: z.number().int().min(0).max(1_000_000).default(0),
    lowStockThreshold: z.number().int().min(0).max(100_000).default(10),
    batchNumber: text(60).optional(),
    expiresOn: optionalDate,
  })
  .refine((v) => !v.expiresOn || v.expiresOn > startOfTodayUtc(), { path: ['expiresOn'], message: 'This expiry date has already passed. Expired stock cannot be added.' })
  .transform(({ price: p, ...rest }) => ({ ...rest, priceMinor: p ?? undefined }));

export const updateItemSchema = z
  .object({
    brandName: text(120).optional(),
    unit: z.enum(STOCK_UNITS).optional(),
    packSize: text(60).optional(),
    price: price.optional(),
    lowStockThreshold: z.number().int().min(0).max(100_000).optional(),
    batchNumber: text(60).optional(),
    expiresOn: nullableDate,
    active: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' })
  .transform((v) => {
    const { price: p, ...rest } = v;
    return 'price' in v ? { ...rest, priceMinor: p } : rest;
  });

export const adjustStockSchema = z
  .object({
    type: z.enum(['restock', 'adjustment', 'damaged', 'expired', 'returned']),
    change: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, 'Enter a quantity other than zero'),
    reason: text(300).optional(),
    batchNumber: text(60).optional(),
    expiresOn: optionalDate,
  })
  .superRefine((v, ctx) => {
    if (['restock', 'returned'].includes(v.type) && v.change < 0) ctx.addIssue({ code: 'custom', path: ['change'], message: 'A restock or return adds stock: use a positive quantity.' });
    if (['damaged', 'expired'].includes(v.type) && v.change > 0) ctx.addIssue({ code: 'custom', path: ['change'], message: 'Damaged or expired stock is removed: use a negative quantity.' });
    if (v.type === 'adjustment' && !v.reason) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Explain why the stock is being adjusted.' });
    if (v.expiresOn && v.expiresOn <= startOfTodayUtc()) ctx.addIssue({ code: 'custom', path: ['expiresOn'], message: 'This expiry date has already passed.' });
  });

export const movementsQuery = paginationQuery;
