/**
 * An appointment between a patient and a doctor.
 *
 * Double booking is prevented by the database itself: while `slotHeld` is true, a partial
 * unique index allows only one appointment per doctor per start time (and one per patient).
 * Cancelling releases the slot by setting `slotHeld` to false.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const APPOINTMENT_STATUSES = Object.freeze(['pending', 'confirmed', 'completed', 'cancelled', 'no_show']);
export const ACTIVE_STATUSES = Object.freeze(['pending', 'confirmed']);

const appointmentSchema = new Schema(
  {
    referenceCode: { type: String, required: true, unique: true },
    patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitioner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitionerProfile: { type: Schema.Types.ObjectId, ref: 'PractitionerProfile', required: true },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    timezone: { type: String, required: true },
    mode: { type: String, enum: ['in_person', 'online'], required: true },
    status: { type: String, enum: APPOINTMENT_STATUSES, default: 'pending' },
    slotHeld: { type: Boolean, default: true },
    reason: { type: String, trim: true, maxlength: 500 },
    symptomAssessment: { type: Schema.Types.ObjectId, ref: 'SymptomAssessment' },
    feeMinor: { type: Number, min: 0 },
    /** For online consultations the doctor shares a link or calls; the platform has no video service. */
    meetingDetails: { type: String, trim: true, maxlength: 500 },
    consent: { type: Schema.Types.ObjectId, ref: 'Consent' },
    confirmedAt: Date,
    completedAt: Date,
    cancellation: {
      by: { type: Schema.Types.ObjectId, ref: 'User' },
      role: { type: String, enum: ['patient', 'doctor', 'system'] },
      reason: { type: String, trim: true, maxlength: 500 },
      at: Date,
    },
    history: [
      {
        _id: false,
        status: String,
        at: { type: Date, default: Date.now },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

appointmentSchema.pre('validate', function setSlotHeld() {
  this.slotHeld = this.status !== 'cancelled';
});

appointmentSchema.index({ practitioner: 1, startAt: 1 }, { unique: true, partialFilterExpression: { slotHeld: true } });
appointmentSchema.index({ patient: 1, startAt: 1 }, { unique: true, partialFilterExpression: { slotHeld: true } });
appointmentSchema.index({ patient: 1, startAt: -1 });
// The doctor's lists cannot use the partial index above (it only covers held slots).
appointmentSchema.index({ practitioner: 1, startAt: -1 });
appointmentSchema.index({ organization: 1, startAt: 1 });
appointmentSchema.index({ status: 1, startAt: 1 });

export const Appointment = mongoose.model('Appointment', appointmentSchema);
