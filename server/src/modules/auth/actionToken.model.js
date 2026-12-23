/**
 * Single-use tokens: sent by email (email verification, password reset) or returned after the
 * password step of a two-factor sign-in.
 * Only the SHA-256 hash is stored; expired tokens are removed by a TTL index.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const TOKEN_PURPOSES = Object.freeze({
  EMAIL_VERIFICATION: 'email_verification',
  PASSWORD_RESET: 'password_reset',
  // Issued after a correct password when two-factor sign-in is on; exchanged for a session with a code.
  MFA_LOGIN: 'mfa_login',
});

const actionTokenSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: { type: String, enum: Object.values(TOKEN_PURPOSES), required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
    attempts: { type: Number, default: 0 }, // wrong codes entered against an MFA_LOGIN token
  },
  { timestamps: true },
);

actionTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ActionToken = mongoose.model('ActionToken', actionTokenSchema);
