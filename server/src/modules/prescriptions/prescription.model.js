/**
 * A prescription written by a verified doctor. Prescriptions are never edited in place:
 * amending creates a new version in the same chain and marks the old one "superseded".
 * Each version stores a SHA-256 hash of its content and the doctor's attestation, so any
 * later change to the stored data can be detected. (This is an integrity check, not a
 * legally recognised digital signature.)
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const itemSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    strength: { type: String, trim: true, maxlength: 60 },
    form: { type: String, trim: true, maxlength: 40 },
    dose: { type: String, required: true, trim: true, maxlength: 80 },
    route: { type: String, trim: true, maxlength: 40 },
    frequency: { type: String, required: true, trim: true, maxlength: 80 },
    durationDays: { type: Number, min: 1, max: 365 },
    asNeeded: { type: Boolean, default: false },
    quantity: { type: String, trim: true, maxlength: 40 },
    instructions: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false },
);

const prescriptionSchema = new Schema(
  {
    referenceCode: { type: String, required: true },
    chainId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true, min: 1 },
    previousVersion: { type: Schema.Types.ObjectId, ref: 'Prescription' },
    status: { type: String, enum: ['active', 'superseded', 'revoked'], default: 'active' },
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitioner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitionerProfile: { type: Schema.Types.ObjectId, ref: 'PractitionerProfile', required: true },
    appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    items: { type: [itemSchema], validate: (v) => v.length >= 1 && v.length <= 20 },
    notes: { type: String, trim: true, maxlength: 1000 },
    issuedAt: { type: Date, required: true },
    validUntil: { type: Date, required: true },
    amendReason: { type: String, trim: true, maxlength: 500 },
    acknowledgedWarnings: [{ _id: false, code: String, message: String }],
    attestation: {
      statement: { type: String, required: true },
      attestedAt: { type: Date, required: true },
      practitionerName: { type: String, required: true },
      licenseCouncil: String,
      licenseNumber: { type: String, required: true },
      contentHash: { type: String, required: true },
    },
    revokedAt: Date,
    revokedReason: { type: String, trim: true, maxlength: 500 },
    supersededAt: Date,
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

prescriptionSchema.index({ chainId: 1, version: 1 }, { unique: true });
prescriptionSchema.index({ referenceCode: 1, version: 1 }, { unique: true });
prescriptionSchema.index({ patient: 1, issuedAt: -1 });
prescriptionSchema.index({ practitioner: 1, issuedAt: -1 });
prescriptionSchema.index({ appointment: 1 });

export const Prescription = mongoose.model('Prescription', prescriptionSchema);
