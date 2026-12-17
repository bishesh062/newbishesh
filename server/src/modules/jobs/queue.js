/**
 * Minimal, reliable job queue on MongoDB.
 *
 *  - enqueue(type, payload, { runAt, dedupeKey, maxAttempts })
 *  - registerJobHandler(type, async (payload, job) => { ... })
 *  - startJobWorker() polls for due jobs; processDueJobs() runs them once (used by tests).
 *
 * Each job is claimed atomically (findOneAndUpdate), so several worker processes can run safely.
 * Failed jobs are retried with exponential backoff; jobs stuck in "running" (worker crashed)
 * are re-queued after a timeout.
 */
import os from 'node:os';
import crypto from 'node:crypto';
import { Job } from './job.model.js';
import { WorkerHeartbeat } from './workerHeartbeat.model.js';
import { logger } from '../../config/logger.js';
import { env } from '../../config/env.js';

const handlers = new Map();
const workerId = `${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;
const STALE_LOCK_MS = 5 * 60_000;
const HEARTBEAT_EVERY_MS = 30_000;
const startedAt = new Date();
let timer = null;
let running = false;
let lastHeartbeatAt = 0;

async function heartbeat() {
  if (Date.now() - lastHeartbeatAt < HEARTBEAT_EVERY_MS) return;
  lastHeartbeatAt = Date.now();
  await WorkerHeartbeat.updateOne(
    { workerId },
    { $set: { lastTickAt: new Date(), hostname: os.hostname(), pid: process.pid, startedAt } },
    { upsert: true },
  );
}

export function registerJobHandler(type, handler) {
  handlers.set(type, handler);
}

export async function enqueue(type, payload = {}, { runAt = new Date(), dedupeKey, maxAttempts = 5 } = {}) {
  try {
    return await Job.create({ type, payload, runAt, dedupeKey, maxAttempts });
  } catch (err) {
    if (err?.code === 11000 && dedupeKey) return null; // already queued — idempotent
    throw err;
  }
}

/** Puts a failed job back in the queue with a fresh set of attempts (administrators). */
export async function retryFailedJob(id) {
  return Job.findOneAndUpdate(
    { _id: id, status: 'failed' },
    { $set: { status: 'queued', runAt: new Date(), attempts: 0, lockedAt: null, lockedBy: null } },
    { returnDocument: 'after' },
  ).lean();
}

/**
 * Moves queued jobs of one type whose payload matches to a new time (for example when an
 * administrator moves the start of an announcement). Running or finished jobs are left alone.
 */
export async function rescheduleJobs(type, payloadMatch, runAt) {
  const filter = { type, status: 'queued' };
  for (const [key, value] of Object.entries(payloadMatch)) filter[`payload.${key}`] = value;
  const res = await Job.updateMany(filter, { $set: { runAt } });
  return res.modifiedCount;
}

/** Cancels queued jobs whose dedupeKey starts with the prefix (e.g. reminders for a cancelled appointment). */
export async function cancelJobs(dedupeKeyPrefix) {
  const escaped = dedupeKeyPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await Job.updateMany({ status: 'queued', dedupeKey: { $regex: `^${escaped}` } }, { $set: { status: 'cancelled' } });
}

function backoffMs(attempt) {
  return Math.min(60 * 60_000, 2 ** attempt * 15_000); // 30s, 1m, 2m, 4m ... capped at 1h
}

async function claimNext() {
  return Job.findOneAndUpdate(
    { status: 'queued', runAt: { $lte: new Date() } },
    { $set: { status: 'running', lockedAt: new Date(), lockedBy: workerId }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, returnDocument: 'after' },
  );
}

async function runJob(job) {
  const handler = handlers.get(job.type);
  try {
    if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
    await handler(job.payload, job);
    await Job.updateOne({ _id: job._id }, { $set: { status: 'completed', completedAt: new Date(), lastError: null } });
  } catch (err) {
    const exhausted = job.attempts >= job.maxAttempts;
    logger.warn({ jobId: String(job._id), type: job.type, attempt: job.attempts, err: err.message }, 'Job failed');
    await Job.updateOne(
      { _id: job._id },
      {
        $set: {
          status: exhausted ? 'failed' : 'queued',
          lastError: String(err.message).slice(0, 1000),
          runAt: new Date(Date.now() + backoffMs(job.attempts)),
          lockedAt: null,
          lockedBy: null,
        },
      },
    );
  }
}

/** Runs every job that is currently due. Returns how many jobs were processed. */
export async function processDueJobs({ max = 100 } = {}) {
  await Job.updateMany(
    { status: 'running', lockedAt: { $lt: new Date(Date.now() - STALE_LOCK_MS) } },
    { $set: { status: 'queued', lockedAt: null, lockedBy: null } },
  );
  let processed = 0;
  while (processed < max) {
    const job = await claimNext();
    if (!job) break;
    await runJob(job);
    processed += 1;
  }
  return processed;
}

const periodicTasks = [];

/**
 * Registers a function the worker runs at most once every `everyMs` (e.g. "find medication doses
 * due now"). Periodic tasks must be idempotent — they create jobs/notifications with dedupe keys —
 * because several worker processes may run them.
 */
export function registerPeriodicTask(name, fn, { everyMs = 60_000 } = {}) {
  periodicTasks.push({ name, fn, everyMs, lastRunAt: 0 });
}

async function tick() {
  if (running) return;
  running = true;
  try {
    await heartbeat().catch((err) => logger.warn({ err: err.message }, 'Worker heartbeat failed'));
    for (const task of periodicTasks) {
      if (Date.now() - task.lastRunAt < task.everyMs) continue;
      task.lastRunAt = Date.now();
      try {
        await task.fn();
      } catch (err) {
        logger.error({ err, task: task.name }, 'Periodic task failed');
      }
    }
    await processDueJobs();
  } catch (err) {
    logger.error({ err }, 'Job worker tick failed');
  } finally {
    running = false;
  }
}

export function startJobWorker({ intervalMs = env.JOB_POLL_INTERVAL_MS, keepAlive = false } = {}) {
  if (timer) return;
  logger.info({ workerId, intervalMs }, 'Job worker started');
  timer = setInterval(tick, intervalMs);
  // Inside the API process the HTTP server keeps Node alive; a standalone worker needs the timer to.
  if (!keepAlive) timer.unref?.();
  tick();
}

export function stopJobWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
