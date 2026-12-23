/**
 * Medical specialisations doctors can register under and patients can filter by. Managed by
 * administrators. A name never changes once created (doctor profiles and symptom-checker
 * suggestions refer to it); a specialisation that should no longer be offered is retired.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const specializationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80, immutable: true },
    nameKey: { type: String, required: true, immutable: true }, // lower-case, for uniqueness
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    retiredAt: Date,
  },
  { timestamps: true },
);

specializationSchema.index({ nameKey: 1 }, { unique: true });
specializationSchema.index({ active: 1, sortOrder: 1, name: 1 });

export const Specialization = mongoose.models.Specialization ?? mongoose.model('Specialization', specializationSchema);
