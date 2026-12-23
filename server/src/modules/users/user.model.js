/**
 * User: one account per person, shared by every portal (patient, doctor, hospital/pharmacy staff,
 * administrator). What a user can do is decided by `roles` and by Membership records.
 */
import mongoose from 'mongoose';
import { ALL_ROLES } from '../../common/permissions.js';

const { Schema } = mongoose;

const notificationPreferencesSchema = new Schema(
  {
    email: { type: Boolean, default: true },
    push: { type: Boolean, default: false },
    sms: { type: Boolean, default: false },
    appointmentReminders: { type: Boolean, default: true },
    medicationReminders: { type: Boolean, default: true },
    orderUpdates: { type: Boolean, default: true },
    announcements: { type: Boolean, default: true },
    // Off by default: notification previews (lock screen, email subject) never contain medical
    // details unless the user explicitly opts in.
    showDetailsInNotifications: { type: Boolean, default: false },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    roles: { type: [{ type: String, enum: ALL_ROLES }], default: [] },
    status: { type: String, enum: ['active', 'suspended', 'deactivated'], default: 'active', index: true },
    statusReason: { type: String, maxlength: 500 },
    emailVerified: { type: Boolean, default: false },
    emailVerifiedAt: Date,
    passwordChangedAt: Date,
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    lastLoginAt: Date,
    // Two-factor sign-in (authenticator app). The secret is encrypted (auth/mfaCrypto.js);
    // recovery codes are stored only as SHA-256 hashes and removed when used.
    mfaEnabled: { type: Boolean, default: false },
    mfaEnabledAt: Date,
    mfaSecret: { type: String, select: false },
    mfaPendingSecret: { type: String, select: false },
    mfaPendingAt: { type: Date, select: false },
    mfaLastStep: { type: Number, select: false },
    mfaRecoveryCodes: { type: [String], select: false, default: undefined },
    timezone: { type: String, default: 'Asia/Kathmandu' },
    locale: { type: String, default: 'en' },
    notificationPreferences: { type: notificationPreferencesSchema, default: () => ({}) },
    acceptedTermsAt: Date,
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

userSchema.index({ roles: 1, status: 1 });
userSchema.index({ name: 'text', email: 'text' });

userSchema.set('toJSON', {
  versionKey: false,
  transform(doc, ret) {
    ret.id = ret._id?.toString();
    delete ret._id;
    delete ret.passwordHash;
    delete ret.failedLoginAttempts;
    delete ret.lockUntil;
    for (const k of ['mfaSecret', 'mfaPendingSecret', 'mfaPendingAt', 'mfaLastStep', 'mfaRecoveryCodes']) delete ret[k];
    return ret;
  },
});

/** Public-safe projection of a user for API responses. */
export function serializeUser(user) {
  if (!user) return null;
  return {
    id: String(user._id ?? user.id),
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    roles: user.roles ?? [],
    status: user.status,
    emailVerified: Boolean(user.emailVerified),
    timezone: user.timezone,
    locale: user.locale,
    notificationPreferences: user.notificationPreferences,
    lastLoginAt: user.lastLoginAt ?? null,
    mfaEnabled: Boolean(user.mfaEnabled),
    createdAt: user.createdAt,
  };
}

export const User = mongoose.model('User', userSchema);
