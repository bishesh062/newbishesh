import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, inject } from 'vitest';

beforeAll(async () => {
  const base = inject('mongoUri');
  const dbName = `test_${crypto.randomBytes(6).toString('hex')}`;
  await mongoose.connect(`${base}${dbName}`);
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
