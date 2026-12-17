/** A document the patient keeps in their health record (lab report, scan, discharge summary…). */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const RECORD_TYPES = Object.freeze(['lab_report', 'imaging', 'discharge_summary', 'prescription', 'vaccination', 'referral', 'other']);

const medicalRecordSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    recordType: { type: String, enum: RECORD_TYPES, default: 'other' },
    recordDate: Date,
    providerName: { type: String, trim: true, maxlength: 160 },
    notes: { type: String, trim: true, maxlength: 1000 },
    file: { type: Schema.Types.ObjectId, ref: 'FileObject', required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

medicalRecordSchema.index({ patient: 1, deletedAt: 1, recordDate: -1 });
medicalRecordSchema.index({ file: 1 });

export const MedicalRecord = mongoose.model('MedicalRecord', medicalRecordSchema);
