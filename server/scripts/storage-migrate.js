/**
 * Moves uploaded files written by the "local" driver (STORAGE_LOCAL_DIR) into MongoDB GridFS.
 *
 *   npm run storage:migrate -w server               # copy each file, then delete the local copy
 *   npm run storage:migrate -w server -- --dry-run  # only report what would move
 *   npm run storage:migrate -w server -- --keep-local
 *
 * Safe to run more than once: files already in GridFS are skipped. Each file is copied, its
 * checksum compared with the one recorded at upload, and only then is the record switched to the
 * new key. Take a backup of the database and the storage folder first (docs/backup.md).
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { env } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { FileObject } from '../src/modules/files/fileObject.model.js';
import { isLocalKey, storage } from '../src/modules/files/storage.js';

const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, 'keep-local': { type: 'boolean' } } });

export async function migrateLocalFiles({ dryRun = false, keepLocal = false, log = console.log } = {}) {
  const baseDir = path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR);
  const result = { moved: 0, missing: 0, mismatched: 0, wouldMove: 0 };
  const cursor = FileObject.find({}).select('+storageKey').cursor();
  for await (const file of cursor) {
    if (!isLocalKey(file.storageKey)) continue;
    const localPath = path.join(baseDir, file.storageKey);
    let buffer;
    try {
      buffer = await fs.readFile(localPath);
    } catch {
      result.missing += 1;
      log(`missing on disk: file ${file._id}`);
      continue;
    }
    if (file.sha256 && crypto.createHash('sha256').update(buffer).digest('hex') !== file.sha256) {
      result.mismatched += 1;
      log(`checksum differs from the upload record, left in place: file ${file._id}`);
      continue;
    }
    if (dryRun) {
      result.wouldMove += 1;
      continue;
    }
    const newKey = await storage.saveWith('gridfs', buffer);
    const updated = await FileObject.updateOne({ _id: file._id, storageKey: file.storageKey }, { $set: { storageKey: newKey } });
    if (updated.modifiedCount !== 1) {
      await storage.remove(newKey); // changed meanwhile: keep the record as it is
      continue;
    }
    if (!keepLocal) await fs.rm(localPath, { force: true });
    result.moved += 1;
  }
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await connectDatabase();
  try {
    const r = await migrateLocalFiles({ dryRun: values['dry-run'], keepLocal: values['keep-local'] });
    console.log(
      values['dry-run']
        ? `Dry run: ${r.wouldMove} file(s) would move to MongoDB; ${r.missing} missing on disk; ${r.mismatched} with a different checksum.`
        : `Moved ${r.moved} file(s) to MongoDB; ${r.missing} missing on disk; ${r.mismatched} left in place (checksum differs).`,
    );
    if (env.STORAGE_DRIVER !== 'gridfs') console.log('Note: STORAGE_DRIVER is not gridfs, so new uploads still go to the local folder.');
  } finally {
    await disconnectDatabase();
  }
}
