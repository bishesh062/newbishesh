/**
 * Single-use tokens sent by email (email verification, password reset).
 * Only the SHA-256 hash is stored; expired tokens are removed by a TTL index.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const TOKEN_PURPOSES = Object.freeze({
  EMAIL_VERIFICATION: 'email_verification',
  PASSWORD_RESET: 'password_reset',
});

const actionTokenSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: { type: String, enum: Object.values(TOKEN_PURPOSES), required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
  },
  { timestamps: true },
);

actionTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ActionToken = mongoose.model('ActionToken', actionTokenSchema);
