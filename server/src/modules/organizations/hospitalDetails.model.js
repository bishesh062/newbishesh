/**
 * Hospital-specific information (1:1 with an Organization of type "hospital").
 * Emergency service information is static, organisation-reported data: the platform never claims
 * live bed or staff availability.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const departmentSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 500 },
  phone: { type: String, trim: true },
});

const hospitalDetailsSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, unique: true },
    hospitalType: {
      type: String,
      enum: ['government', 'private', 'community', 'teaching', 'nonprofit', 'other'],
      default: 'private',
    },
    departments: { type: [departmentSchema], default: [] },
    services: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    emergency: {
      available: { type: Boolean, default: false },
      is24x7: { type: Boolean, default: false },
      phone: { type: String, trim: true },
      notes: { type: String, trim: true, maxlength: 500 },
      lastConfirmedAt: Date,
    },
    totalBeds: { type: Number, min: 0 },
  },
  { timestamps: true },
);

hospitalDetailsSchema.index({ services: 1 });
hospitalDetailsSchema.index({ 'emergency.available': 1 });

export const HospitalDetails = mongoose.model('HospitalDetails', hospitalDetailsSchema);
