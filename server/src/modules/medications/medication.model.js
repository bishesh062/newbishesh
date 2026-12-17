/**
 * Medication reminders built from a doctor's prescription.
 *
 *  - MedicationSchedule: one medicine (one item of one prescription version). It keeps a copy of
 *    the prescriber's instructions, which the patient cannot change, and the reminder times the
 *    patient chose to follow them, in the patient's time zone.
 *  - MedicationDose: the dose log ("dose history"). One record per scheduled dose time once it
 *    is due or answered, plus free entries for "when needed" medicines.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SCHEDULE_STATUSES = Object.freeze(['active', 'paused', 'completed', 'stopped']);
export const DOSE_STATUSES = Object.freeze(['due', 'taken', 'skipped', 'missed']);
export const GRACE_MINUTES = Object.freeze([30, 60, 120, 240]);

const remindersSchema = new Schema(
  {
    enabled: { type: Boolean, default: true },
    push: { type: Boolean, default: true },
    email: { type: Boolean, default: false },
    missedDoseAlert: { type: Boolean, default: true },
    graceMinutes: { type: Number, enum: GRACE_MINUTES, default: 60 },
  },
  { _id: false },
);

const scheduleSchema = new Schema(
  {
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    prescription: { type: Schema.Types.ObjectId, ref: 'Prescription', required: true },
    prescriptionChain: { type: Schema.Types.ObjectId, required: true },
    itemIndex: { type: Number, required: true, min: 0, max: 19 },
    // Copy of the prescribed item (read-only for the patient).
    medicine: {
      name: { type: String, required: true },
      strength: String,
      form: String,
      route: String,
    },
    instructions: {
      dose: { type: String, required: true },
      frequency: { type: String, required: true },
      durationDays: Number,
      asNeeded: Boolean,
      quantity: String,
      text: String,
      prescriber: String,
      referenceCode: String,
      version: Number,
      issuedAt: Date,
    },
    frequency: {
      kind: { type: String, required: true },
      label: String,
      dosesPerDay: Number,
      everyDays: Number,
      daysPerWeek: Number,
      everyHours: Number,
    },
    mode: { type: String, enum: ['scheduled', 'as_needed'], required: true },
    times: { type: [String], default: [] }, // local "HH:mm"
    everyDays: { type: Number, default: 1, min: 1, max: 30 },
    weekdays: { type: [Number], default: [] }, // 1 = Monday ... 7 = Sunday
    timezone: { type: String, required: true },
    startDate: { type: String, required: true }, // local YYYY-MM-DD
    endDate: String, // local YYYY-MM-DD, inclusive
    reminders: { type: remindersSchema, default: () => ({}) },
    status: { type: String, enum: SCHEDULE_STATUSES, default: 'active' },
    pausedReason: { type: String, enum: ['patient', 'prescription_updated', null] },
    stoppedReason: { type: String, enum: ['patient', 'prescription_revoked', 'replaced', null] },
    statusChangedAt: Date,
    nextDoseAt: Date,
    confirmedAt: { type: Date, required: true }, // patient confirmed the times follow the prescription
  },
  { timestamps: true },
);

scheduleSchema.index({ prescription: 1, itemIndex: 1 }, { unique: true });
scheduleSchema.index({ patient: 1, status: 1 });
scheduleSchema.index({ prescriptionChain: 1, status: 1 });
scheduleSchema.index({ status: 1, nextDoseAt: 1 });

const doseSchema = new Schema(
  {
    schedule: { type: Schema.Types.ObjectId, ref: 'MedicationSchedule', required: true },
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    scheduledFor: Date, // null for "when needed" entries
    at: { type: Date, required: true }, // scheduledFor, or takenAt for "when needed" entries (sorting)
    status: { type: String, enum: DOSE_STATUSES, required: true },
    missAt: Date, // when an unanswered dose counts as missed
    takenAt: Date,
    recordedAt: Date,
    note: { type: String, maxlength: 300 },
    source: { type: String, enum: ['reminder', 'patient'], required: true },
    reminder: {
      notificationId: { type: Schema.Types.ObjectId, ref: 'Notification' },
      sentAt: Date,
    },
    missedNotificationId: { type: Schema.Types.ObjectId, ref: 'Notification' },
  },
  { timestamps: true },
);

doseSchema.index({ schedule: 1, scheduledFor: 1 }, { unique: true, partialFilterExpression: { scheduledFor: { $type: 'date' } } });
doseSchema.index({ patient: 1, at: -1 });
doseSchema.index({ schedule: 1, at: -1 });
doseSchema.index({ status: 1, missAt: 1 });

export const MedicationSchedule = mongoose.model('MedicationSchedule', scheduleSchema);
export const MedicationDose = mongoose.model('MedicationDose', doseSchema);
