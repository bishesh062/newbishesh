/**
 * Records a licensed clinician's review of one rule-set version. The engine reports results as
 * "clinically reviewed" only while an approved review exists for the version in use.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const rulesetReviewSchema = new Schema(
  {
    version: { type: String, required: true },
    outcome: { type: String, enum: ['approved', 'changes_requested'], required: true },
    reviewerName: { type: String, required: true, trim: true, maxlength: 120 },
    reviewerQualification: { type: String, trim: true, maxlength: 160 },
    reviewerRegistration: { type: String, required: true, trim: true, maxlength: 80 },
    reviewedAt: { type: Date, required: true },
    notes: { type: String, trim: true, maxlength: 4000 },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

rulesetReviewSchema.index({ version: 1, createdAt: -1 });

export const RulesetReview = mongoose.model('RulesetReview', rulesetReviewSchema);
