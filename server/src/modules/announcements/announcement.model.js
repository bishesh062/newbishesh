/**
 * Platform announcements from the administrators (service information, planned maintenance).
 * Shown as a banner to the chosen audience while active; optionally sent as a notification.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ANNOUNCEMENT_AUDIENCES = Object.freeze([
  { key: 'everyone', label: 'Everyone, including visitors who are not signed in' },
  { key: 'signed_in', label: 'Everyone who is signed in' },
  { key: 'patients', label: 'Patients' },
  { key: 'doctors', label: 'Doctors' },
  { key: 'organization_staff', label: 'Hospital and pharmacy staff' },
]);
export const ANNOUNCEMENT_SEVERITIES = Object.freeze([
  { key: 'info', label: 'Information' },
  { key: 'maintenance', label: 'Planned maintenance' },
  { key: 'important', label: 'Important' },
]);
export const AUDIENCE_KEYS = ANNOUNCEMENT_AUDIENCES.map((a) => a.key);
export const SEVERITY_KEYS = ANNOUNCEMENT_SEVERITIES.map((s) => s.key);

const announcementSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    audience: { type: String, enum: AUDIENCE_KEYS, required: true },
    severity: { type: String, enum: SEVERITY_KEYS, default: 'info' },
    status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft' },
    startsAt: Date,
    endsAt: Date,
    notifyUsers: { type: Boolean, default: false },
    fanout: {
      status: { type: String, enum: ['not_requested', 'queued', 'done', 'cancelled'], default: 'not_requested' },
      recipients: { type: Number, default: 0 },
      completedAt: Date,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    archivedAt: Date,
    archivedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

announcementSchema.index({ status: 1, audience: 1, startsAt: 1 });

export const Announcement = mongoose.model('Announcement', announcementSchema);
