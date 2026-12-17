/** Pharmacy-specific information (1:1 with an Organization of type "pharmacy"). */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const pharmacyDetailsSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, unique: true },
    licenseNumber: { type: String, trim: true, maxlength: 80 },
    licenseAuthority: { type: String, trim: true, default: 'Department of Drug Administration (Nepal)', maxlength: 160 },
    licenseExpiresOn: Date,
    ownerName: { type: String, trim: true, maxlength: 120 },
    responsiblePharmacist: {
      name: { type: String, trim: true, maxlength: 120 },
      registrationNumber: { type: String, trim: true, maxlength: 60 },
      phone: { type: String, trim: true },
    },
    homeDelivery: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const PharmacyDetails = mongoose.model('PharmacyDetails', pharmacyDetailsSchema);
