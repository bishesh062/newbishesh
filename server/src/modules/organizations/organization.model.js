/**
 * Organisation: a hospital or a pharmacy. People act on behalf of an organisation through
 * Membership records; the organisation itself never logs in.
 *
 * Type-specific information lives in HospitalDetails / PharmacyDetails (1:1), keeping this
 * collection small and common to both types.
 */
import mongoose from 'mongoose';
import { addressSchema, geoPointSchema, openingHoursSchema } from '../../common/schemas.js';
import { ALL_ORG_TYPES, ALL_VERIFICATION_STATUSES, VERIFICATION_STATUS } from '../../common/permissions.js';

const { Schema } = mongoose;

const organizationSchema = new Schema(
  {
    type: { type: String, enum: ALL_ORG_TYPES, required: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    registrationNumber: { type: String, trim: true, maxlength: 80 },
    registrationAuthority: { type: String, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 3000 },
    contact: {
      phone: { type: String, trim: true },
      emergencyPhone: { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true, maxlength: 254 },
      website: { type: String, trim: true, maxlength: 300 },
    },
    address: { type: addressSchema, default: () => ({}) },
    location: { type: geoPointSchema, default: undefined },
    logo: { type: Schema.Types.ObjectId, ref: 'FileObject' },
    photos: [{ type: Schema.Types.ObjectId, ref: 'FileObject' }],
    verificationDocuments: [{ type: Schema.Types.ObjectId, ref: 'FileObject' }],
    operatingHours: { type: [openingHoursSchema], default: [] },
    is24x7: { type: Boolean, default: false },

    verificationStatus: { type: String, enum: ALL_VERIFICATION_STATUSES, default: VERIFICATION_STATUS.DRAFT },
    verificationNotes: { type: String, maxlength: 1000 },
    submittedAt: Date,
    verifiedAt: Date,
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

organizationSchema.index({ type: 1, verificationStatus: 1 });
organizationSchema.index({ type: 1, 'address.district': 1 });
organizationSchema.index({ location: '2dsphere' });
organizationSchema.index({ name: 'text', 'address.municipality': 'text', 'address.district': 'text' });

export const Organization = mongoose.model('Organization', organizationSchema);
