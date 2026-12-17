/**
 * Session: one per signed-in device. Holds the hash of the current refresh token.
 * Refresh tokens rotate on every use; presenting an old token outside the short grace window is
 * treated as token theft and revokes the session.
 * Expired sessions are deleted automatically by MongoDB's TTL monitor.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const sessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    refreshTokenHash: { type: String, required: true, select: false },
    previousTokenHash: { type: String, select: false },
    rotatedAt: Date,
    userAgent: { type: String, maxlength: 400 },
    ip: { type: String, maxlength: 64 },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    revokedReason: { type: String, maxlength: 100 },
  },
  { timestamps: true },
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.model('Session', sessionSchema);
