/**
 * Metadata for an uploaded file. The bytes live in private storage (see storage.js) under a
 * random key; they are only reachable through an authenticated download endpoint that checks
 * permissions for the file's `purpose` — never through a public URL (except `public_image`).
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const FILE_PURPOSES = Object.freeze([
  'medical_record', // patient document (lab report, discharge summary...)
  'expense_receipt', // patient receipt
  'practitioner_credential', // doctor licence / degree certificates
  'organization_document', // hospital/pharmacy registration and licence documents
  'public_image', // doctor photo, organisation logo (publicly viewable)
]);

const fileObjectSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    purpose: { type: String, enum: FILE_PURPOSES, required: true },
    storageKey: { type: String, required: true, unique: true, select: false },
    originalName: { type: String, required: true, maxlength: 255 },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    deletedAt: Date,
  },
  { timestamps: true },
);

export const FileObject = mongoose.model('FileObject', fileObjectSchema);
