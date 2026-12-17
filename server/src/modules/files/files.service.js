/**
 * Stores uploads and decides who may download them.
 *
 * Each file has a `purpose`; modules register an access policy per purpose (for example the
 * patients module decides who may open a medical record). Unknown purposes are denied.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { FileObject } from './fileObject.model.js';
import { storage } from './storage.js';
import { errors } from '../../common/errors.js';
import { ROLES } from '../../common/permissions.js';

const policies = new Map();

/**
 * policy(auth, file, req) -> Promise<{ allowed: boolean, audit?: { action, subjectPatient } }>
 */
export function registerFileAccessPolicy(purpose, policy) {
  policies.set(purpose, policy);
}

// Public images (doctor photos, organisation logos) can be viewed by anyone.
registerFileAccessPolicy('public_image', async () => ({ allowed: true }));

function safeOriginalName(name) {
  const base = path.basename(String(name ?? 'file')).replace(/[^\w.\- ()]/g, '_');
  return base.slice(-150) || 'file';
}

export async function storeUpload(file, { owner, purpose, organization }) {
  const storageKey = await storage.save(file.buffer);
  try {
    return await FileObject.create({
      owner,
      organization,
      purpose,
      storageKey,
      originalName: safeOriginalName(file.originalname),
      mimeType: file.detectedMime,
      size: file.size,
      sha256: crypto.createHash('sha256').update(file.buffer).digest('hex'),
    });
  } catch (err) {
    await storage.remove(storageKey);
    throw err;
  }
}

/** Soft-deletes the metadata and removes the stored bytes. */
export async function deleteStoredFile(fileId, ownerFilter = {}) {
  const file = await FileObject.findOne({ _id: fileId, deletedAt: null, ...ownerFilter }).select('+storageKey');
  if (!file) return false;
  file.deletedAt = new Date();
  await file.save();
  await storage.remove(file.storageKey);
  return true;
}

export function serializeFile(file) {
  if (!file) return null;
  return {
    id: String(file._id),
    purpose: file.purpose,
    originalName: file.originalName,
    mimeType: file.mimeType,
    size: file.size,
    createdAt: file.createdAt,
    url: `/api/files/${file._id}`,
  };
}

export async function authorizeFileAccess(auth, fileId, req) {
  const file = await FileObject.findOne({ _id: fileId, deletedAt: null }).select('+storageKey').lean();
  if (!file) throw errors.notFound('File');
  if (file.purpose !== 'public_image' && !auth) throw errors.unauthenticated();

  // Owners can always read their own uploads.
  if (auth && String(file.owner) === auth.userId) return { file, audit: null };

  const policy = policies.get(file.purpose);
  const decision = policy ? await policy(auth, file, req) : { allowed: false };
  if (!decision.allowed && auth?.roles?.includes(ROLES.SUPER_ADMIN) && ['practitioner_credential', 'organization_document'].includes(file.purpose)) {
    return { file, audit: { action: 'admin.document.view' } };
  }
  if (!decision.allowed) throw errors.forbidden('You do not have access to this file');
  return { file, audit: decision.audit ?? null };
}

export function openFileStream(file) {
  return storage.createReadStream(file.storageKey);
}
