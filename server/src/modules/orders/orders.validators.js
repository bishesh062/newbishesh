import { z } from 'zod';
import { addressInput, moneyToMinor, objectId, paginationQuery, phone, requiredText, text } from '../../common/validation.js';
import { ORDER_STATUSES } from './pharmacyOrder.model.js';

export const idParams = z.object({ id: objectId });
export const orgOrderParams = z.object({ orgId: objectId, id: objectId });
export const orgParams = z.object({ orgId: objectId });

export const createOrderSchema = z
  .object({
    pharmacyId: objectId,
    prescriptionId: objectId.optional(),
    items: z.array(z.object({ inventoryItemId: objectId, quantity: z.number().int().min(1).max(100) })).max(20).default([]),
    fulfilment: z.enum(['pickup', 'delivery']).default('pickup'),
    deliveryAddress: addressInput.optional(),
    contactPhone: phone,
    note: text(500).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.fulfilment === 'delivery' && !(v.deliveryAddress?.district && (v.deliveryAddress.line1 || v.deliveryAddress.locality))) {
      ctx.addIssue({ code: 'custom', path: ['deliveryAddress'], message: 'Enter the delivery address (street or locality, and district).' });
    }
    const ids = v.items.map((i) => i.inventoryItemId);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Add each product once and change its quantity instead.' });
  });

export const patientListQuery = paginationQuery.extend({ status: z.enum([...ORDER_STATUSES, 'open', 'closed']).optional() });
export const cancelSchema = z.object({ reason: text(500).optional() });

export const orgListQuery = paginationQuery.extend({
  status: z.enum([...ORDER_STATUSES, 'open']).optional(),
  q: z.string().trim().max(20).optional(),
});

const rxLine = z.number().int().min(0).max(19);

export const quoteSchema = z
  .object({
    lines: z.array(z.object({ inventoryItemId: objectId, quantity: z.number().int().min(1).max(1000), prescriptionLine: rxLine.optional() })).min(1, 'Add at least one product').max(30),
    unavailable: z
      .array(z.object({ prescriptionLine: rxLine.optional(), name: text(160).optional(), note: text(300).optional() }).refine((u) => u.prescriptionLine != null || u.name, 'Say which medicine is unavailable'))
      .max(20)
      .default([]),
    deliveryFee: moneyToMinor.optional(),
    note: text(500).optional(),
    validHours: z.number().int().min(1).max(72).default(24),
  })
  .transform(({ deliveryFee, ...rest }) => ({ ...rest, deliveryFeeMinor: deliveryFee ?? 0 }));

export const advanceSchema = z.object({ status: z.enum(['preparing', 'ready']), note: text(300).optional() });

export const dispenseSchema = z
  .object({ amountPaid: moneyToMinor.optional(), note: text(300).optional() })
  .transform(({ amountPaid, ...rest }) => ({ ...rest, amountPaidMinor: amountPaid }));

export const rejectSchema = z.object({ reason: requiredText(500, 'Reason') });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');
export const reportQuery = z.object({ from: day.optional(), to: day.optional() });
