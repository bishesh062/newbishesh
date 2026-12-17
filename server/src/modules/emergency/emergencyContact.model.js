/**
 * Emergency phone numbers shown on the public emergency page.
 *
 * No number is built into the code. Administrators add each number with its source, and mark it
 * verified only after checking it against an official source. Unverified numbers are shown with
 * a clear "unverified" label so nobody mistakes them for confirmed information.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const EMERGENCY_CATEGORIES = Object.freeze(['ambulance', 'police', 'fire', 'hospital', 'poison', 'mental_health', 'women_children', 'disaster', 'tourist', 'other']);

const emergencyContactSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: EMERGENCY_CATEGORIES, required: true },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    alternatePhones: { type: [{ type: String, trim: true, maxlength: 20 }], default: [] },
    description: { type: String, trim: true, maxlength: 500 },
    available24x7: { type: Boolean, default: false },
    coverage: {
      scope: { type: String, enum: ['national', 'province', 'district'], default: 'national' },
      province: String,
      district: String,
    },
    source: {
      name: { type: String, trim: true, maxlength: 160 },
      url: { type: String, trim: true, maxlength: 500 },
      retrievedAt: Date,
    },
    verificationStatus: { type: String, enum: ['unverified', 'verified'], default: 'unverified' },
    verificationNotes: { type: String, trim: true, maxlength: 500 },
    verifiedAt: Date,
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastCheckedAt: Date,
    displayOrder: { type: Number, default: 100 },
    active: { type: Boolean, default: true },
    isSeedData: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

emergencyContactSchema.index({ active: 1, 'coverage.scope': 1, 'coverage.district': 1 });

export const EmergencyContact = mongoose.model('EmergencyContact', emergencyContactSchema);
