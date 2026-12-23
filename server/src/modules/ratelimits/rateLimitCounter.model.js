/**
 * Shared rate-limit counters (RATE_LIMIT_STORE=mongo): one document per limiter and client key,
 * deleted automatically by MongoDB once its window has passed. Holds hashed client keys only.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const rateLimitCounterSchema = new Schema(
  {
    _id: { type: String }, // "<limiter>:<sha256 of the client key>"
    hits: { type: Number, required: true },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false, collection: 'ratelimitcounters' },
);

rateLimitCounterSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitCounter = mongoose.models.RateLimitCounter ?? mongoose.model('RateLimitCounter', rateLimitCounterSchema);
