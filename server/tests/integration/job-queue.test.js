/**
 * The background job queue behind reminders, notifications and emails (master specification §30:
 * notification scheduling). Retries with backoff, gives up after the last attempt, recovers jobs
 * left behind by a crashed worker, never queues duplicates, and keeps running when one task fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getApp, resetDatabase } from '../helpers.js';
import { Job } from '../../src/modules/jobs/job.model.js';
import { WorkerHeartbeat } from '../../src/modules/jobs/workerHeartbeat.model.js';
import { cancelJobs, enqueue, processDueJobs, registerJobHandler, registerPeriodicTask, rescheduleJobs, retryFailedJob, startJobWorker, stopJobWorker } from '../../src/modules/jobs/queue.js';
import { logger } from '../../src/config/logger.js';

const SECOND = 1000;
let failuresLeft = 0;
const seen = [];
registerJobHandler('test.flaky', async (payload) => {
  seen.push(payload.n);
  if (failuresLeft > 0) {
    failuresLeft -= 1;
    throw new Error('Synthetic failure');
  }
});

/** Makes a queued job due now, as if its backoff delay had passed. */
const makeDue = (id) => Job.updateOne({ _id: id }, { $set: { runAt: new Date(Date.now() - SECOND) } });

describe('Job queue', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
    seen.length = 0;
    failuresLeft = 0;
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    vi.spyOn(logger, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    stopJobWorker();
    vi.restoreAllMocks();
  });

  it('retries a failing job with growing delays, gives up after the last attempt, and can be retried by an admin', async () => {
    failuresLeft = 10;
    const job = await enqueue('test.flaky', { n: 1 }, { maxAttempts: 3 });
    const delays = [];
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const before = Date.now();
      expect(await processDueJobs()).toBe(1);
      const after = await Job.findById(job._id).lean();
      expect(after.attempts).toBe(attempt);
      expect(after.lastError).toBe('Synthetic failure');
      expect(after.lockedBy).toBeNull();
      delays.push(Math.round((after.runAt.getTime() - before) / SECOND));
      expect(after.status).toBe(attempt < 3 ? 'queued' : 'failed');
      expect(await processDueJobs()).toBe(0); // not due again until the delay has passed
      await makeDue(job._id);
    }
    expect(delays.slice(0, 2)).toEqual([30, 60]);
    expect(await processDueJobs()).toBe(0); // failed jobs stay failed

    failuresLeft = 0;
    const retried = await retryFailedJob(job._id);
    expect(retried).toMatchObject({ status: 'queued', attempts: 0 });
    expect(await processDueJobs()).toBe(1);
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'completed', lastError: null });
    expect(await retryFailedJob(job._id)).toBeNull(); // only failed jobs can be retried
  });

  it('fails jobs nobody can handle, with the reason recorded', async () => {
    const job = await enqueue('test.unknown', {}, { maxAttempts: 1 });
    await processDueJobs();
    expect(await Job.findById(job._id).lean()).toMatchObject({ status: 'failed', lastError: 'No handler registered for job type "test.unknown"' });
  });

  it('picks up jobs left running by a crashed worker, but not ones still being worked on', async () => {
    const abandoned = await Job.create({ type: 'test.flaky', payload: { n: 2 }, status: 'running', attempts: 1, lockedAt: new Date(Date.now() - 10 * 60 * SECOND), lockedBy: 'crashed-worker', runAt: new Date() });
    const busy = await Job.create({ type: 'test.flaky', payload: { n: 3 }, status: 'running', attempts: 1, lockedAt: new Date(), lockedBy: 'live-worker', runAt: new Date() });
    expect(await processDueJobs()).toBe(1);
    expect(seen).toEqual([2]);
    expect((await Job.findById(abandoned._id).lean()).status).toBe('completed');
    expect((await Job.findById(busy._id).lean()).status).toBe('running');
  });

  it('queues a job once per key, cancels by exact prefix, and moves only matching queued jobs', async () => {
    expect(await enqueue('test.flaky', { n: 4 }, { dedupeKey: 'reminder:a.1:08:00' })).toBeTruthy();
    expect(await enqueue('test.flaky', { n: 4 }, { dedupeKey: 'reminder:a.1:08:00' })).toBeNull();
    await enqueue('test.flaky', { n: 5 }, { dedupeKey: 'reminder:aX1:08:00', runAt: new Date(Date.now() + 3600 * SECOND) });
    expect(await Job.countDocuments()).toBe(2);

    // "." in the prefix is a character, not "any character".
    await cancelJobs('reminder:a.1:');
    const byKey = Object.fromEntries((await Job.find().lean()).map((j) => [j.dedupeKey, j.status]));
    expect(byKey).toEqual({ 'reminder:a.1:08:00': 'cancelled', 'reminder:aX1:08:00': 'queued' });

    const later = new Date(Date.now() + 7200 * SECOND);
    expect(await rescheduleJobs('test.flaky', { n: 5 }, later)).toBe(1);
    expect(await rescheduleJobs('test.flaky', { n: 4 }, later)).toBe(0); // cancelled jobs are left alone
    expect((await Job.findOne({ dedupeKey: 'reminder:aX1:08:00' }).lean()).runAt.getTime()).toBe(later.getTime());
  });

  it('runs periodic tasks and due jobs on each tick, keeps going when a task throws, and records a heartbeat', async () => {
    let healthyRuns = 0;
    registerPeriodicTask('test.broken', async () => {
      throw new Error('Synthetic periodic failure');
    }, { everyMs: 10 });
    registerPeriodicTask('test.healthy', async () => {
      healthyRuns += 1;
    }, { everyMs: 10 });
    await enqueue('test.flaky', { n: 6 });

    startJobWorker({ intervalMs: 25 });
    await vi.waitFor(async () => {
      expect(healthyRuns).toBeGreaterThanOrEqual(2);
      expect(seen).toContain(6);
      expect(await WorkerHeartbeat.countDocuments()).toBe(1);
    }, { timeout: 3000, interval: 25 });
    stopJobWorker();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ task: 'test.broken' }), 'Periodic task failed');
    await new Promise((r) => setTimeout(r, 60)); // let a tick in progress finish before the next test
  });
});
