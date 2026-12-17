/**
 * In-app notification (one per recipient). Email and push deliveries triggered by it are
 * tracked in `delivery` so failures are visible to administrators.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const NOTIFICATION_CATEGORIES = Object.freeze([
  'account', // verification decisions, security
  'appointment',
  'prescription',
  'order',
  'medication',
  'affiliation',
  'organization',
  'announcement',
  'expense', // budget alerts (in-app only)
]);

const deliverySchema = new Schema(
  {
    status: { type: String, enum: ['not_requested', 'queued', 'sent', 'failed', 'skipped'], default: 'not_requested' },
    attempts: { type: Number, default: 0 },
    lastError: String,
    sentAt: Date,
  },
  { _id: false },
);

const notificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    category: { type: String, enum: NOTIFICATION_CATEGORIES, required: true },
    type: { type: String, required: true }, // e.g. appointment.confirmed
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, maxlength: 1000 },
    link: { type: String, maxlength: 300 },
    sensitive: { type: Boolean, default: false },
    // Generic wording used for email and push when the notification is sensitive and the user has
    // not chosen to see details there (e.g. "A scheduled reminder is due").
    preview: {
      title: { type: String, maxlength: 120 },
      body: { type: String, maxlength: 300 },
    },
    readAt: Date,
    delivery: {
      email: { type: deliverySchema, default: () => ({}) },
      push: { type: deliverySchema, default: () => ({}) },
    },
    dedupeKey: String,
  },
  { timestamps: true },
);

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
// Notifications are kept for one year.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });

export const Notification = mongoose.model('Notification', notificationSchema);
