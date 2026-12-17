/**
 * Membership links a user to an organisation with a role and explicit permissions.
 * Invitations are memberships in status "invited", bound to an email address; only a signed-in
 * user whose *verified* email matches can accept.
 */
import mongoose from 'mongoose';
import { ALL_ORG_TYPES } from '../../common/permissions.js';

const { Schema } = mongoose;

const membershipSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    organizationType: { type: String, enum: ALL_ORG_TYPES, required: true },
    role: { type: String, required: true },
    permissions: { type: [String], default: [] },
    status: { type: String, enum: ['invited', 'active', 'declined', 'removed'], default: 'active' },
    isOwner: { type: Boolean, default: false },
    title: { type: String, trim: true, maxlength: 80 },
    invitedEmail: { type: String, lowercase: true, trim: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    invitedAt: Date,
    acceptedAt: Date,
    removedAt: Date,
    removedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

membershipSchema.index({ user: 1, status: 1 });
membershipSchema.index({ organization: 1, status: 1 });
membershipSchema.index({ user: 1, organization: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
membershipSchema.index({ invitedEmail: 1, organization: 1 }, { unique: true, partialFilterExpression: { status: 'invited' } });

export const Membership = mongoose.model('Membership', membershipSchema);
