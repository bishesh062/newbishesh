/**
 * Starts one real MongoDB server (mongodb-memory-server) for the whole test run.
 * Each test file then uses its own database on it, so files can run in parallel.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod;

export default async function setup(project) {
  mongod = await MongoMemoryServer.create();
  project.provide('mongoUri', mongod.getUri());
  return async () => {
    await mongod.stop();
  };
}
