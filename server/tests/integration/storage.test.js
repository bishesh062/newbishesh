import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { PDF_BYTES, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { env } from '../../src/config/env.js';
import { storage, GRIDFS_BUCKET } from '../../src/modules/files/storage.js';
import { FileObject } from '../../src/modules/files/fileObject.model.js';
import { migrateLocalFiles } from '../../scripts/storage-migrate.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

describe('File storage', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });

  it('stores uploads in MongoDB (GridFS) by default, and reads and deletes them', async () => {
    expect(storage.driver).toBe('gridfs');
    const key = await storage.save(Buffer.from('synthetic content'));
    expect(key).toMatch(/^gfs\/[a-f0-9]{24}$/);
    expect(await storage.exists(key)).toBe(true);
    expect(await text(storage.createReadStream(key))).toBe('synthetic content');
    const stored = await mongoose.connection.db.collection(`${GRIDFS_BUCKET}.files`).findOne({});
    expect(stored.filename).not.toContain('synthetic'); // only a random name is stored
    await storage.remove(key);
    expect(await storage.exists(key)).toBe(false);
    await storage.remove(key); // removing twice is harmless
  });

  it('serves an uploaded document from GridFS through the API', async () => {
    const user = await createUser({ roles: ['patient'] });
    const api = await login(user.email);
    const up = await api.post('/api/patients/me/records').field('title', 'Synthetic report').field('recordType', 'lab_report').attach('file', PDF_BYTES, { filename: 'report.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    const file = await FileObject.findOne({ owner: user._id }).select('+storageKey').lean();
    expect(file.storageKey).toMatch(/^gfs\//);
    const res = await api.get(`/api/files/${file._id}`).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
    expect(res.status).toBe(200);
    expect(sha(res.body)).toBe(file.sha256);
  });

  it('still reads files written by the local driver, and rejects keys the server could not have made', async () => {
    const key = await storage.saveWith('local', Buffer.from('old local file'));
    expect(key).toMatch(/^\d{4}\/\d{2}\/[a-f0-9-]{36}$/);
    expect(await text(storage.createReadStream(key))).toBe('old local file');
    await storage.remove(key);
    for (const bad of ['../../etc/passwd', 'gfs/../x', 'gfs/123', '']) expect(() => storage.createReadStream(bad)).toThrow(/Invalid storage key/);
  });

  it('moves local files into MongoDB, verifying each checksum', async () => {
    const owner = new mongoose.Types.ObjectId();
    const good = Buffer.from('synthetic good file');
    const goodKey = await storage.saveWith('local', good);
    const badKey = await storage.saveWith('local', Buffer.from('changed on disk'));
    const record = (storageKey, buffer) => FileObject.create({ owner, purpose: 'medical_record', storageKey, originalName: 'x.pdf', mimeType: 'application/pdf', size: buffer.length, sha256: sha(buffer) });
    const a = await record(goodKey, good);
    const b = await record(badKey, Buffer.from('original content'));
    const c = await record('2026/01/00000000-0000-4000-8000-000000000000', good); // file gone from disk

    expect(await migrateLocalFiles({ dryRun: true, log: () => {} })).toMatchObject({ wouldMove: 1, missing: 1, mismatched: 1 });
    expect(await migrateLocalFiles({ log: () => {} })).toMatchObject({ moved: 1, missing: 1, mismatched: 1 });

    const moved = await FileObject.findById(a._id).select('+storageKey').lean();
    expect(moved.storageKey).toMatch(/^gfs\//);
    expect(await text(storage.createReadStream(moved.storageKey))).toBe('synthetic good file');
    await expect(fs.access(path.resolve(env.STORAGE_LOCAL_DIR, goodKey))).rejects.toThrow(); // local copy removed
    expect((await FileObject.findById(b._id).select('+storageKey').lean()).storageKey).toBe(badKey); // left in place
    expect((await FileObject.findById(c._id).select('+storageKey').lean()).storageKey).toMatch(/^2026\//);
    expect(await migrateLocalFiles({ log: () => {} })).toMatchObject({ moved: 0 }); // idempotent
    await storage.remove(badKey);
  });
});
