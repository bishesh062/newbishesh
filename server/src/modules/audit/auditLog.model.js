/**
 * Audit trail for sensitive activity: viewing medical records, prescription changes, consent
 * changes, verification decisions, inventory changes and administrative access.
 * Audit entries are append-only (no update/delete endpoints exist).
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    actorRoles: [String],
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String },
    // The patient whose data was touched, so patients can see who accessed their records.
    subjectPatient: { type: Schema.Types.ObjectId, ref: 'User' },
    outcome: { type: String, enum: ['success', 'denied'], default: 'success' },
    metadata: { type: Schema.Types.Mixed },
    ip: String,
    userAgent: String,
    requestId: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ organization: 1, createdAt: -1 });
auditLogSchema.index({ subjectPatient: 1, createdAt: -1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 }); // the administrators' log, newest first

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
