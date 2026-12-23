/**
 * Doctor's professional profile. A doctor is an individual user; hospital affiliations are
 * separate records (DoctorAffiliation) so one doctor can work with several hospitals.
 *
 * Verification: draft → pending (submitted with documents) → verified | rejected; admins can
 * suspend. Only verified practitioners appear in search and can issue prescriptions.
 */
import mongoose from 'mongoose';
import { addressSchema, geoPointSchema } from '../../common/schemas.js';
import { ALL_VERIFICATION_STATUSES, VERIFICATION_STATUS } from '../../common/permissions.js';

const { Schema } = mongoose;

const qualificationSchema = new Schema({
  degree: { type: String, required: true, trim: true, maxlength: 120 },
  institution: { type: String, trim: true, maxlength: 200 },
  year: { type: Number, min: 1950, max: 2100 },
});

const availabilitySchema = new Schema({
  dayOfWeek: { type: Number, min: 0, max: 6, required: true },
  startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  slotMinutes: { type: Number, min: 10, max: 120, default: 20 },
  mode: { type: String, enum: ['in_person', 'online'], default: 'in_person' },
  // Optional: the hospital where this session takes place (must be an active affiliation).
  organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
});

const timeOffSchema = new Schema({
  from: { type: Date, required: true },
  to: { type: Date, required: true },
  reason: { type: String, trim: true, maxlength: 200 },
});

const practitionerProfileSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    displayName: { type: String, required: true, trim: true, maxlength: 140 },
    title: { type: String, default: 'Dr.', maxlength: 20 },
    licenseNumber: { type: String, required: true, trim: true, maxlength: 60 },
    licenseCouncil: { type: String, default: 'Nepal Medical Council', maxlength: 120 },
    // One of the specialisations in the Specialization collection (checked when saved through the API).
    specialization: { type: String, required: true, trim: true, maxlength: 80 },
    qualifications: { type: [qualificationSchema], default: [] },
    experienceYears: { type: Number, min: 0, max: 70 },
    bio: { type: String, trim: true, maxlength: 2000 },
    languages: { type: [String], default: ['English', 'Nepali'] },
    consultationFeeMinor: { type: Number, min: 0 },
    consultationModes: { type: [{ type: String, enum: ['in_person', 'online'] }], default: ['in_person'] },
    practiceAddress: { type: addressSchema, default: () => ({}) },
    practiceLocation: { type: geoPointSchema, default: undefined },
    contactPhone: { type: String, trim: true },
    photo: { type: Schema.Types.ObjectId, ref: 'FileObject' },
    credentialDocuments: [{ type: Schema.Types.ObjectId, ref: 'FileObject' }],
    availability: { type: [availabilitySchema], default: [] },
    timeOff: { type: [timeOffSchema], default: [] },

    verificationStatus: { type: String, enum: ALL_VERIFICATION_STATUSES, default: VERIFICATION_STATUS.DRAFT },
    verificationNotes: { type: String, maxlength: 1000 },
    submittedAt: Date,
    verifiedAt: Date,
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

practitionerProfileSchema.index({ verificationStatus: 1, specialization: 1 });
practitionerProfileSchema.index({ 'practiceAddress.district': 1, verificationStatus: 1 });
practitionerProfileSchema.index({ displayName: 'text', specialization: 'text', bio: 'text' });
// A licence number can belong to only one *verified* profile. Unverified duplicates are allowed
// so that someone squatting a number cannot block the real doctor; admins resolve conflicts.
practitionerProfileSchema.index(
  { licenseCouncil: 1, licenseNumber: 1 },
  { unique: true, partialFilterExpression: { verificationStatus: 'verified' } },
);
practitionerProfileSchema.index({ practiceLocation: '2dsphere' });

export const PractitionerProfile = mongoose.model('PractitionerProfile', practitionerProfileSchema);
