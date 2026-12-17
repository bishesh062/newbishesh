/**
 * Medicine reference entry, maintained by platform administrators.
 *
 * It describes *what a product is* (generic name, strength, form, whether it needs a
 * prescription) — never how much to take: the platform does not give dosing advice. An entry is
 * only shown publicly once an administrator publishes it, and publishing requires at least one
 * cited source. Pharmacies may suggest missing entries; suggestions stay drafts until reviewed.
 */
import mongoose from 'mongoose';
import { sourceSchema } from '../../common/schemas.js';

const { Schema } = mongoose;

export const MEDICINE_FORMS = Object.freeze([
  'tablet', 'capsule', 'syrup', 'suspension', 'solution', 'drops', 'injection', 'infusion', 'cream', 'ointment',
  'gel', 'inhaler', 'powder', 'sachet', 'suppository', 'patch', 'spray', 'other',
]);
export const MEDICINE_ROUTES = Object.freeze(['oral', 'topical', 'injection', 'inhalation', 'eye', 'ear', 'nasal', 'rectal', 'vaginal', 'other']);
export const MEDICINE_STATUSES = Object.freeze(['draft', 'published', 'archived']);

export function identityKeyOf({ genericName, strength, form }) {
  const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${norm(genericName)}|${norm(strength).replace(/\s+/g, '')}|${norm(form)}`;
}

const medicineSchema = new Schema(
  {
    genericName: { type: String, required: true, trim: true, maxlength: 160 },
    brandNames: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    strength: { type: String, trim: true, maxlength: 80 },
    form: { type: String, enum: MEDICINE_FORMS, required: true },
    route: { type: String, enum: MEDICINE_ROUTES, default: 'oral' },
    category: { type: String, trim: true, maxlength: 120 },
    // Safer default: treat as prescription-only until an administrator records otherwise.
    requiresPrescription: { type: Boolean, default: true },
    // Narcotic / psychotropic medicines are never ordered through the platform.
    controlled: { type: Boolean, default: false },
    description: { type: String, trim: true, maxlength: 2000 },
    sources: { type: [sourceSchema], default: [] },
    status: { type: String, enum: MEDICINE_STATUSES, default: 'draft' },
    identityKey: { type: String, required: true, unique: true },
    suggestedBy: {
      organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
      user: { type: Schema.Types.ObjectId, ref: 'User' },
      note: { type: String, trim: true, maxlength: 500 },
      at: Date,
    },
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

medicineSchema.pre('validate', function setDerivedFields() {
  this.identityKey = identityKeyOf(this);
  // A controlled medicine always needs a prescription, whatever the form sent.
  if (this.controlled) this.requiresPrescription = true;
});

medicineSchema.index({ status: 1, genericName: 1 });
medicineSchema.index({ brandNames: 1 });

export const Medicine = mongoose.model('Medicine', medicineSchema);

/** Human-readable product name, e.g. "Paracetamol 500 mg tablet". */
export function medicineDisplayName(m) {
  return [m.genericName, m.strength, m.form].filter(Boolean).join(' ');
}
