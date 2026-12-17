/**
 * Pharmacy inventory.
 *
 * InventoryItem: one product line a pharmacy stocks (a medicine from the reference database,
 * optionally a specific brand, counted in one unit). Price and stock are reported by the
 * pharmacy; the public sees "in stock / limited stock" and the time of the last update — never a
 * guarantee. A few pharmacy and medicine fields are copied onto each item (kept in sync through
 * domain events) so availability searches need no joins and can use a geo index.
 *
 * StockMovement: append-only history of every stock change (who, when, why, linked order).
 * Quantities are never edited directly — only through movements — so stock can be reconciled.
 */
import mongoose from 'mongoose';
import { geoPointSchema } from '../../common/schemas.js';

const { Schema } = mongoose;

export const STOCK_UNITS = Object.freeze(['tablet', 'capsule', 'strip', 'bottle', 'tube', 'vial', 'ampoule', 'sachet', 'inhaler', 'pack', 'unit']);
export const MOVEMENT_TYPES = Object.freeze(['initial', 'restock', 'adjustment', 'damaged', 'expired', 'returned', 'dispensed']);

const inventoryItemSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    medicine: { type: Schema.Types.ObjectId, ref: 'Medicine', required: true },
    brandName: { type: String, trim: true, maxlength: 120 },
    brandKey: { type: String, default: '' },
    unit: { type: String, enum: STOCK_UNITS, default: 'unit' },
    packSize: { type: String, trim: true, maxlength: 60 },
    priceMinor: { type: Number, min: 0 }, // price per unit in paisa; absent = "ask the pharmacy"
    quantity: { type: Number, min: 0, default: 0, validate: Number.isInteger },
    lowStockThreshold: { type: Number, min: 0, default: 10 },
    batchNumber: { type: String, trim: true, maxlength: 60 },
    expiresOn: Date,
    active: { type: Boolean, default: true },
    lastStockUpdateAt: Date,
    priceUpdatedAt: Date,
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },

    // Copies kept in sync with the Medicine (MEDICINE_UPDATED event).
    medicineName: { type: String, required: true },
    medicineStatus: { type: String, default: 'published' },
    requiresPrescription: { type: Boolean, default: true },
    controlled: { type: Boolean, default: false },

    // Copies kept in sync with the pharmacy (ORGANIZATION_UPDATED event).
    pharmacy: {
      name: String,
      verified: { type: Boolean, default: false },
      province: String,
      district: String,
      municipality: String,
      location: { type: geoPointSchema, default: undefined },
      homeDelivery: { type: Boolean, default: false },
      is24x7: { type: Boolean, default: false },
      licenseExpiresOn: Date,
    },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

inventoryItemSchema.pre('validate', function setBrandKey() {
  this.brandKey = (this.brandName ?? '').trim().toLowerCase();
});

inventoryItemSchema.index({ organization: 1, medicine: 1, brandKey: 1, unit: 1 }, { unique: true });
inventoryItemSchema.index({ organization: 1, medicineName: 1 });
inventoryItemSchema.index({ medicine: 1, 'pharmacy.verified': 1, active: 1 });
inventoryItemSchema.index({ 'pharmacy.location': '2dsphere' });

export const InventoryItem = mongoose.model('InventoryItem', inventoryItemSchema);

const stockMovementSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    item: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    medicine: { type: Schema.Types.ObjectId, ref: 'Medicine', required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    change: { type: Number, required: true },
    quantityAfter: { type: Number, required: true },
    reason: { type: String, trim: true, maxlength: 300 },
    batchNumber: { type: String, trim: true, maxlength: 60 },
    order: { type: Schema.Types.ObjectId, ref: 'PharmacyOrder' },
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

stockMovementSchema.index({ organization: 1, createdAt: -1 });
stockMovementSchema.index({ item: 1, createdAt: -1 });
stockMovementSchema.index({ organization: 1, type: 1, createdAt: -1 });

export const StockMovement = mongoose.model('StockMovement', stockMovementSchema);
