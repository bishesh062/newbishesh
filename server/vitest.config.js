import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/globalSetup.js'],
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.js'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      EMAIL_PROVIDER: 'memory',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_ENABLED: 'false',
      LOG_LEVEL: 'silent',
      MAPS_PROVIDER: 'none',
      RUN_JOBS_IN_PROCESS: 'false',
      STORAGE_LOCAL_DIR: path.join(os.tmpdir(), 'healthcare-test-storage'),
      // Test-only key (32 zero-free synthetic bytes); real deployments generate their own.
      MFA_ENCRYPTION_KEY: Buffer.from('synthetic-test-key-not-for-prod!').toString('base64'),
      CLIENT_URL: 'http://localhost:5173',
      CORS_ORIGINS: 'http://localhost:5173',
    },
  },
});
