/**
 * A patient's order to one pharmacy.
 *
 *   requested → quoted → confirmed → preparing → ready → dispensed
 *        ↘ cancelled (patient) / rejected (pharmacy) / expired (no answer in time)
 *
 * The patient may attach one of their own prescriptions: attaching it is what lets that
 * pharmacy's staff read it (every read is audited). The pharmacist — not the platform — decides
 * which product fulfils each prescribed line, and prices come from the pharmacy's inventory at
 * the time of the quote. Payment is made at the pharmacy; the platform does not take payments.
 */
import mongoose from 'mongoose';
import { addressSchema } from '../../common/schemas.js';

const { Schema } = mongoose;

export const ORDER_STATUSES = Object.freeze(['requested', 'quoted', 'confirmed', 'preparing', 'ready', 'dispensed', 'cancelled', 'rejected', 'expired']);
export const OPEN_STATUSES = Object.freeze(['requested', 'quoted', 'confirmed', 'preparing', 'ready']);

const requestedItemSchema = new Schema(
  {
    inventoryItem: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    medicine: { type: Schema.Types.ObjectId, ref: 'Medicine', required: true },
    name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1, max: 1000 },
  },
  { _id: false },
);

const lineSchema = new Schema(
  {
    inventoryItem: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    medicine: { type: Schema.Types.ObjectId, ref: 'Medicine', required: true },
    name: { type: String, required: true },
    brandName: String,
    unit: String,
    quantity: { type: Number, required: true, min: 1, max: 1000 },
    unitPriceMinor: { type: Number, required: true, min: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
    requiresPrescription: { type: Boolean, default: false },
    prescriptionLine: { type: Number, min: 0 }, // index into prescription.items
  },
  { _id: false },
);

const historySchema = new Schema(
  { status: String, at: { type: Date, default: Date.now }, by: { type: Schema.Types.ObjectId, ref: 'User' }, note: String },
  { _id: false },
);

const pharmacyOrderSchema = new Schema(
  {
    referenceCode: { type: String, required: true, unique: true },
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    pharmacy: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    prescription: { type: Schema.Types.ObjectId, ref: 'Prescription' },
    status: { type: String, enum: ORDER_STATUSES, default: 'requested' },
    fulfilment: { type: String, enum: ['pickup', 'delivery'], default: 'pickup' },
    deliveryAddress: { type: addressSchema, default: undefined },
    contactPhone: { type: String, trim: true },
    patientNote: { type: String, trim: true, maxlength: 500 },
    requestedItems: { type: [requestedItemSchema], default: [] },

    lines: { type: [lineSchema], default: [] },
    unavailable: { type: [{ _id: false, prescriptionLine: Number, name: String, note: String }], default: [] },
    subtotalMinor: { type: Number, min: 0 },
    deliveryFeeMinor: { type: Number, min: 0, default: 0 },
    totalMinor: { type: Number, min: 0 },
    pharmacyNote: { type: String, trim: true, maxlength: 500 },
    quotedAt: Date,
    quotedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    quoteExpiresAt: Date,

    confirmedAt: Date,
    preparingAt: Date,
    readyAt: Date,
    dispensingStartedAt: Date, // set while stock is being removed, so an order is never dispensed twice
    dispensedAt: Date,
    dispensedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    dispensedByName: String,
    amountPaidMinor: { type: Number, min: 0 },
    cancelledAt: Date,
    cancelReason: { type: String, trim: true, maxlength: 500 },
    rejectedAt: Date,
    rejectReason: { type: String, trim: true, maxlength: 500 },
    expiredAt: Date,
    history: { type: [historySchema], default: [] },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

pharmacyOrderSchema.index({ patient: 1, createdAt: -1 });
pharmacyOrderSchema.index({ pharmacy: 1, status: 1, createdAt: -1 });
pharmacyOrderSchema.index({ prescription: 1, status: 1 });
pharmacyOrderSchema.index({ status: 1, quoteExpiresAt: 1 });

export const PharmacyOrder = mongoose.model('PharmacyOrder', pharmacyOrderSchema);
