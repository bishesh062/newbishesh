/**
 * Background job stored in MongoDB.
 *
 * Why not Redis/BullMQ? For this project's volume a MongoDB-backed queue gives retries,
 * scheduling, de-duplication and crash recovery without operating another service. The queue
 * API (enqueue / handlers) is small enough to swap for BullMQ later — see docs/architecture.md.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const jobSchema = new Schema(
  {
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['queued', 'running', 'completed', 'failed', 'cancelled'], default: 'queued' },
    runAt: { type: Date, default: Date.now },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    lastError: String,
    lockedAt: Date,
    lockedBy: String,
    completedAt: Date,
    // Prevents the same logical job (e.g. "reminder for appointment X, 24h before") being queued twice.
    dedupeKey: { type: String },
  },
  { timestamps: true },
);

jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
// Completed jobs are kept for 14 days for troubleshooting, then removed.
jobSchema.index({ completedAt: 1 }, { expireAfterSeconds: 14 * 24 * 3600 });

export const Job = mongoose.model('Job', jobSchema);
