/**
 * Doctor ↔ hospital affiliation. Either side can start it (hospital invites, or doctor
 * requests); the other side must accept. A doctor is never affiliated just by typing a
 * hospital's name. `isOpen` marks invitations/requests/active links, so only one can exist per pair.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const affiliationSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    practitioner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    practitionerProfile: { type: Schema.Types.ObjectId, ref: 'PractitionerProfile', required: true },
    status: { type: String, enum: ['invited', 'requested', 'active', 'declined', 'ended'], required: true },
    isOpen: { type: Boolean, default: true },
    initiatedBy: { type: String, enum: ['organization', 'practitioner'], required: true },
    department: { type: String, trim: true, maxlength: 120 },
    title: { type: String, trim: true, maxlength: 80 },
    message: { type: String, trim: true, maxlength: 500 },
    startedAt: Date,
    endedAt: Date,
    endedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    history: [{ status: String, at: { type: Date, default: Date.now }, by: { type: Schema.Types.ObjectId, ref: 'User' }, _id: false }],
  },
  { timestamps: true },
);

affiliationSchema.index({ organization: 1, practitioner: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
affiliationSchema.index({ practitioner: 1, status: 1 });
affiliationSchema.index({ organization: 1, status: 1 });

affiliationSchema.pre('save', function setOpenFlag() {
  this.isOpen = ['invited', 'requested', 'active'].includes(this.status);
});

export const DoctorAffiliation = mongoose.model('DoctorAffiliation', affiliationSchema);
