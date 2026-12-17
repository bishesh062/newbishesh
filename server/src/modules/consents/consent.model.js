/**
 * A patient's permission for one doctor to see parts of their health information.
 *
 * Doctors see nothing about a patient beyond their own appointments, notes and prescriptions
 * unless an active consent covers the requested scope. Patients can revoke at any time.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const CONSENT_SCOPES = Object.freeze(['profile', 'records', 'prescriptions', 'assessments', 'consultations']);

const consentSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    grantee: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    granteeProfile: { type: Schema.Types.ObjectId, ref: 'PractitionerProfile', required: true },
    scopes: { type: [{ type: String, enum: CONSENT_SCOPES }], validate: (v) => v.length > 0 },
    status: { type: String, enum: ['active', 'revoked'], default: 'active' },
    /** Null means "until I revoke it". */
    expiresAt: { type: Date, default: null },
    appointment: { type: Schema.Types.ObjectId, ref: 'Appointment' },
    grantedAt: { type: Date, default: Date.now },
    revokedAt: Date,
  },
  { timestamps: true },
);

consentSchema.index({ patient: 1, grantee: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
consentSchema.index({ grantee: 1, status: 1 });

export const Consent = mongoose.model('Consent', consentSchema);
