/**
 * Patient profile and self-reported medical history. One per patient user.
 * Uploaded documents live in MedicalRecord; prescriptions, assessments and consultations have
 * their own collections — this keeps the profile small and avoids one oversized document.
 */
import mongoose from 'mongoose';
import { addressSchema } from '../../common/schemas.js';

const { Schema } = mongoose;

const emergencyContactSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  relationship: { type: String, trim: true, maxlength: 60 },
  phone: { type: String, required: true, trim: true },
});

const allergySchema = new Schema({
  substance: { type: String, required: true, trim: true, maxlength: 120 },
  reaction: { type: String, trim: true, maxlength: 300 },
  severity: { type: String, enum: ['mild', 'moderate', 'severe', 'unknown'], default: 'unknown' },
  notedAt: { type: Date, default: Date.now },
});

const conditionSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  status: { type: String, enum: ['active', 'managed', 'resolved'], default: 'active' },
  since: Date,
  notes: { type: String, trim: true, maxlength: 500 },
});

const medicationSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  dose: { type: String, trim: true, maxlength: 80 },
  frequency: { type: String, trim: true, maxlength: 80 },
  startedOn: Date,
  notes: { type: String, trim: true, maxlength: 300 },
});

const historyEventSchema = new Schema({
  type: { type: String, enum: ['surgery', 'hospitalization', 'vaccination', 'other'], default: 'other' },
  description: { type: String, required: true, trim: true, maxlength: 300 },
  date: Date,
});

const patientProfileSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    dateOfBirth: Date,
    sex: { type: String, enum: ['female', 'male', 'other', 'prefer_not_to_say'] },
    bloodGroup: { type: String, enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown'], default: 'unknown' },
    address: { type: addressSchema, default: () => ({}) },
    emergencyContacts: { type: [emergencyContactSchema], validate: [(v) => v.length <= 5, 'At most 5 emergency contacts'] },
    allergies: { type: [allergySchema], validate: [(v) => v.length <= 50, 'Too many allergies'] },
    conditions: { type: [conditionSchema], validate: [(v) => v.length <= 50, 'Too many conditions'] },
    currentMedications: { type: [medicationSchema], validate: [(v) => v.length <= 50, 'Too many medications'] },
    pastHistory: { type: [historyEventSchema], validate: [(v) => v.length <= 100, 'Too many history entries'] },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const PatientProfile = mongoose.model('PatientProfile', patientProfileSchema);
