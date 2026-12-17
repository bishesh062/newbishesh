/**
 * The doctor's notes for one appointment. Drafts can be edited freely; once finalised, changes
 * are kept as amendments (with the previous text and a reason) so the record is never silently
 * rewritten.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const vitalsSchema = new Schema(
  {
    bpSystolic: { type: Number, min: 40, max: 300 },
    bpDiastolic: { type: Number, min: 20, max: 200 },
    pulse: { type: Number, min: 20, max: 250 },
    temperatureC: { type: Number, min: 30, max: 45 },
    respiratoryRate: { type: Number, min: 4, max: 80 },
    spo2: { type: Number, min: 50, max: 100 },
    weightKg: { type: Number, min: 0.3, max: 400 },
    heightCm: { type: Number, min: 20, max: 260 },
  },
  { _id: false },
);

export const NOTE_FIELDS = Object.freeze(['chiefComplaint', 'history', 'examination', 'assessment', 'plan', 'advice']);

const consultationSchema = new Schema(
  {
    appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true, unique: true },
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitioner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitionerProfile: { type: Schema.Types.ObjectId, ref: 'PractitionerProfile', required: true },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    chiefComplaint: { type: String, trim: true, maxlength: 1000 },
    history: { type: String, trim: true, maxlength: 5000 },
    examination: { type: String, trim: true, maxlength: 5000 },
    /** The doctor's own clinical impression. Written by the doctor, never generated. */
    assessment: { type: String, trim: true, maxlength: 3000 },
    plan: { type: String, trim: true, maxlength: 3000 },
    /** Instructions written for the patient. */
    advice: { type: String, trim: true, maxlength: 3000 },
    vitals: { type: vitalsSchema, default: undefined },
    followUpDate: Date,
    status: { type: String, enum: ['draft', 'finalized'], default: 'draft' },
    finalizedAt: Date,
    amendments: [
      {
        _id: false,
        at: { type: Date, default: Date.now },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
        reason: { type: String, required: true, maxlength: 500 },
        previous: Schema.Types.Mixed,
      },
    ],
  },
  { timestamps: true },
);

consultationSchema.index({ patient: 1, createdAt: -1 });
consultationSchema.index({ practitioner: 1, createdAt: -1 });

export const Consultation = mongoose.model('Consultation', consultationSchema);
