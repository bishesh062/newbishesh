/**
 * Standalone background worker (`npm run worker`). Use it when RUN_JOBS_IN_PROCESS=false so the
 * API processes stay focused on HTTP traffic and workers can be scaled separately.
 */
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { startJobWorker, stopJobWorker } from './modules/jobs/queue.js';
import './modules/jobs/registerJobs.js';

await connectDatabase();
startJobWorker({ keepAlive: true });
logger.info('Worker running');

const stop = async () => {
  stopJobWorker();
  await disconnectDatabase();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
