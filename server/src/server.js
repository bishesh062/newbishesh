/**
 * Process entry point: connect to MongoDB, start the HTTP server and (optionally) the
 * background job worker, and shut down gracefully on SIGINT/SIGTERM.
 */
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { startJobWorker, stopJobWorker } from './modules/jobs/queue.js';
import './modules/jobs/registerJobs.js';

async function main() {
  if (env.jwtSecretIsEphemeral) {
    logger.warn('JWT_ACCESS_SECRET is not set: using a random development secret (fine for local development only).');
  }
  if (env.EMAIL_PROVIDER === 'console') {
    logger.warn('EMAIL_PROVIDER=console: emails are printed to this log, not delivered.');
  }

  await connectDatabase();
  const app = createApp();
  const server = app.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}/api`));

  if (env.RUN_JOBS_IN_PROCESS) startJobWorker();

  const shutdown = async (signal) => {
    logger.info({ signal }, 'Shutting down');
    stopJobWorker();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
