/**
 * MongoDB connection management (Mongoose).
 */
import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

mongoose.set('strictQuery', true);

export async function connectDatabase(uri = env.MONGODB_URI) {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    autoIndex: env.MONGODB_AUTO_INDEX,
  });
  logger.info({ db: mongoose.connection.name }, 'MongoDB connected');
  return mongoose.connection;
}

export async function disconnectDatabase() {
  // A deliberate shutdown is not worth a warning.
  mongoose.connection.removeAllListeners('disconnected');
  await mongoose.disconnect();
}

/** True when the driver currently has a usable connection (used by the health check). */
export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}
