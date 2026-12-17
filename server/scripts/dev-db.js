/**
 * Runs a local MongoDB for development without installing MongoDB or Docker.
 * It uses the MongoDB binary downloaded by mongodb-memory-server, but stores data on disk in
 * server/.data/db, so your data survives restarts. Stop it with Ctrl+C.
 *
 *   npm run db:dev        (then, in another terminal: npm run dev)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(here, '../.data/db');
const port = Number(process.env.DEV_DB_PORT ?? 27017);
fs.mkdirSync(dbPath, { recursive: true });

const server = await MongoMemoryServer.create({
  instance: { port, dbPath, storageEngine: 'wiredTiger' },
});

console.log(`\nLocal MongoDB running at ${server.getUri()}`);
console.log(`Data directory: ${dbPath}`);
console.log('Use MONGODB_URI=mongodb://127.0.0.1:27017/healthcare_dev (the default). Press Ctrl+C to stop.\n');

const stop = async () => {
  await server.stop({ doCleanup: false, force: false });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30); // keep the process alive
