import mongoose from 'mongoose';
import { MedicalRecord } from './medicalRecord.model.js';
import { FileObject } from '../files/fileObject.model.js';
import { deleteStoredFile, registerFileAccessPolicy, serializeFile } from '../files/files.service.js';
import { hasConsent } from '../consents/consents.service.js';
import { errors } from '../../common/errors.js';
import { paginate } from '../../common/utils/pagination.js';

// A doctor may open a record file only while the patient shares "records" with them.
registerFileAccessPolicy('medical_record', async (auth, file) => {
  if (!auth) return { allowed: false };
  const allowed = await hasConsent(auth.userId, file.owner, 'records');
  return allowed ? { allowed: true, audit: { action: 'record.file.view', subjectPatient: file.owner } } : { allowed: false };
});

export function serializeRecord(r, file) {
  return {
    id: String(r._id),
    title: r.title,
    recordType: r.recordType,
    recordDate: r.recordDate ?? null,
    providerName: r.providerName ?? null,
    notes: r.notes ?? null,
    file: serializeFile(file),
    createdAt: r.createdAt,
  };
}

async function withFiles(records) {
  const files = await FileObject.find({ _id: { $in: records.map((r) => r.file) } }).lean();
  const byId = new Map(files.map((f) => [String(f._id), f]));
  return records.map((r) => serializeRecord(r, byId.get(String(r.file))));
}

export async function listRecords(patientId, { recordType, page, limit }) {
  const filter = { patient: patientId, deletedAt: null };
  if (recordType) filter.recordType = recordType;
  const { items, meta } = await paginate(MedicalRecord, filter, { page, limit, sort: { recordDate: -1, createdAt: -1 } });
  return { items: await withFiles(items), meta };
}

export async function createRecord(patientId, fileDoc, input) {
  const record = await MedicalRecord.create({ ...input, patient: patientId, uploadedBy: patientId, file: fileDoc._id });
  return serializeRecord(record.toObject(), fileDoc.toObject?.() ?? fileDoc);
}

async function ownRecord(patientId, recordId) {
  if (!mongoose.isValidObjectId(recordId)) throw errors.notFound('Record');
  const record = await MedicalRecord.findOne({ _id: recordId, patient: patientId, deletedAt: null });
  if (!record) throw errors.notFound('Record');
  return record;
}

export async function updateRecord(patientId, recordId, changes) {
  const record = await ownRecord(patientId, recordId);
  for (const [k, v] of Object.entries(changes)) record.set(k, v === undefined ? undefined : v);
  await record.save();
  const [serialized] = await withFiles([record.toObject()]);
  return serialized;
}

export async function deleteRecord(patientId, recordId) {
  const record = await ownRecord(patientId, recordId);
  record.deletedAt = new Date();
  await record.save();
  await deleteStoredFile(record.file, { owner: patientId });
}
