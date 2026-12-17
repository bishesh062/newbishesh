/** A saved symptom check. Only stored when a signed-in patient chooses to save it. */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const symptomAssessmentSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    subject: { type: String, enum: ['self', 'other'], default: 'self' },
    inputs: {
      symptoms: [String],
      redFlags: [String],
      freeText: { type: String, maxlength: 1000 },
      ageYears: Number,
      ageMonths: Number,
      sex: String,
      pregnant: Boolean,
      durationDays: Number,
      severity: String,
    },
    level: { type: String, enum: ['emergency', 'urgent', 'soon', 'self_care'], required: true },
    result: { type: Schema.Types.Mixed, required: true },
    ruleSetVersion: { type: String, required: true },
    clinicallyReviewed: { type: Boolean, default: false },
  },
  { timestamps: true },
);

symptomAssessmentSchema.index({ user: 1, createdAt: -1 });

export const SymptomAssessment = mongoose.model('SymptomAssessment', symptomAssessmentSchema);
