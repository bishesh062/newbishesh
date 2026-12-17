/**
 * System status for Super Admins: what is running, what is configured, and what needs attention.
 *
 * It reports counts and configuration only. Job payloads are never returned (they can hold email
 * addresses and sign-in links), and stored error messages are scrubbed of email addresses and
 * long tokens before they are shown.
 */
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { isDatabaseConnected } from '../../config/db.js';
import { Job } from '../jobs/job.model.js';
import { WorkerHeartbeat } from '../jobs/workerHeartbeat.model.js';
import { retryFailedJob } from '../jobs/queue.js';
import { Notification } from '../notifications/notification.model.js';
import { PushSubscription } from '../notifications/pushSubscription.model.js';
import { pushEnabled } from '../notifications/providers/push.provider.js';
import { getEmailProvider } from '../notifications/providers/email.provider.js';
import { queueEmail } from '../notifications/email.service.js';
import { notificationEmail } from '../notifications/email.templates.js';
import { mapsEnabled, providerInfo } from '../maps/maps.service.js';
import { EmergencyContact } from '../emergency/emergencyContact.model.js';
import { HealthArticle } from '../content/healthArticle.model.js';
import { Medicine } from '../medicines/medicine.model.js';
import { isCurrentVersionReviewed } from '../symptoms/symptoms.service.js';
import { errors } from '../../common/errors.js';

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
const MINUTE = 60_000;
const WORKER_SILENT_AFTER_MS = 2 * MINUTE;
const JOB_DELAY_WARNING_MS = 5 * MINUTE;

/** Removes email addresses, credentials in URLs and long tokens from an error message. */
export function scrubError(message) {
  if (!message) return null;
  return String(message)
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b(token|key|secret|password|pass|auth)=([^&\s]+)/gi, '$1=[redacted]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .slice(0, 300);
}

function serializeJob(j) {
  return {
    id: String(j._id),
    type: j.type,
    status: j.status,
    attempts: j.attempts,
    maxAttempts: j.maxAttempts,
    error: scrubError(j.lastError),
    runAt: j.runAt,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
    completedAt: j.completedAt ?? null,
  };
}

async function databaseStatus() {
  if (!isDatabaseConnected()) return { connected: false, latencyMs: null };
  const started = performance.now();
  try {
    await mongoose.connection.db.admin().ping();
    return { connected: true, latencyMs: Math.round(performance.now() - started) };
  } catch {
    return { connected: false, latencyMs: null };
  }
}

async function jobStatus(now) {
  const dayAgo = new Date(now.getTime() - 24 * 60 * MINUTE);
  const [byStatus, due, oldestDue, failed24h, completed24h, byType, failures, workers] = await Promise.all([
    Job.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Job.countDocuments({ status: 'queued', runAt: { $lte: now } }),
    Job.findOne({ status: 'queued', runAt: { $lte: now } }).sort({ runAt: 1 }).select('runAt').lean(),
    Job.countDocuments({ status: 'failed', updatedAt: { $gte: dayAgo } }),
    Job.countDocuments({ status: 'completed', completedAt: { $gte: dayAgo } }),
    Job.aggregate([{ $match: { status: { $in: ['queued', 'running', 'failed'] } } }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]),
    Job.find({ status: 'failed' }).sort({ updatedAt: -1 }).limit(10).lean(),
    WorkerHeartbeat.find({ lastTickAt: { $gte: new Date(now.getTime() - WORKER_SILENT_AFTER_MS) } }).sort({ lastTickAt: -1 }).lean(),
  ]);
  const counts = { queued: 0, running: 0, failed: 0, completed: 0, cancelled: 0 };
  for (const c of byStatus) counts[c._id] = c.n;
  const types = new Map();
  for (const { _id, n } of byType) {
    const row = types.get(_id.type) ?? { type: _id.type, queued: 0, running: 0, failed: 0 };
    row[_id.status] = n;
    types.set(_id.type, row);
  }
  return {
    runsInApiProcess: env.RUN_JOBS_IN_PROCESS,
    workers: workers.map((w) => ({ id: w.workerId, hostname: w.hostname, pid: w.pid, startedAt: w.startedAt, lastSeenAt: w.lastTickAt })),
    counts,
    dueNow: due,
    oldestDueSeconds: oldestDue ? Math.max(0, Math.round((now - oldestDue.runAt) / 1000)) : 0,
    failedLast24h: failed24h,
    completedLast24h: completed24h,
    byType: [...types.values()].sort((a, b) => a.type.localeCompare(b.type)),
    recentFailures: failures.map(serializeJob),
  };
}

async function deliveryStatus(now) {
  const dayAgo = new Date(now.getTime() - 24 * 60 * MINUTE);
  const [email, push, subscriptions] = await Promise.all([
    Notification.aggregate([{ $match: { createdAt: { $gte: dayAgo } } }, { $group: { _id: '$delivery.email.status', n: { $sum: 1 } } }]),
    Notification.aggregate([{ $match: { createdAt: { $gte: dayAgo } } }, { $group: { _id: '$delivery.push.status', n: { $sum: 1 } } }]),
    PushSubscription.countDocuments(),
  ]);
  const tally = (rows) => {
    const out = { queued: 0, sent: 0, failed: 0, skipped: 0 };
    for (const r of rows) if (r._id in out) out[r._id] = r.n;
    return out;
  };
  return { emailLast24h: tally(email), pushLast24h: tally(push), pushSubscriptions: subscriptions };
}

const usesPublicOsm = () =>
  [env.NOMINATIM_URL, env.OVERPASS_URL, env.OSRM_URL].some((u) => /nominatim\.openstreetmap\.org|overpass-api\.de|router\.project-osrm\.org/.test(u));

export async function systemStatus(now = new Date()) {
  const [database, jobs, delivery, verifiedContacts, publishedArticles, publishedMedicines, rulesReviewed] = await Promise.all([
    databaseStatus(),
    jobStatus(now),
    deliveryStatus(now),
    EmergencyContact.countDocuments({ verificationStatus: 'verified', active: true }),
    HealthArticle.countDocuments({ status: 'published' }),
    Medicine.countDocuments({ status: 'published' }),
    isCurrentVersionReviewed(),
  ]);
  const email = getEmailProvider();
  const maps = providerInfo();

  const attention = [];
  const add = (level, area, message) => attention.push({ level, area, message });
  if (!database.connected) add('critical', 'Database', 'The database is not connected.');
  if (!jobs.workers.length) {
    add('critical', 'Background jobs', 'No background worker has reported in the last 2 minutes. Emails, push notifications and medication reminders are not being sent.');
  }
  if (jobs.oldestDueSeconds * 1000 > JOB_DELAY_WARNING_MS) add('warning', 'Background jobs', `Background jobs are waiting longer than usual (the oldest for ${Math.round(jobs.oldestDueSeconds / 60)} minutes).`);
  if (jobs.failedLast24h) add('warning', 'Background jobs', `${jobs.failedLast24h} background job${jobs.failedLast24h === 1 ? '' : 's'} failed in the last 24 hours.`);
  if (!email.live) add('warning', 'Email', `Email is not delivered: EMAIL_PROVIDER=${email.name} only ${email.name === 'console' ? 'prints messages to the server log' : 'keeps messages in memory'}. Nobody receives verification, password-reset or notification emails.`);
  if (delivery.emailLast24h.failed) add('warning', 'Email', `${delivery.emailLast24h.failed} notification email${delivery.emailLast24h.failed === 1 ? '' : 's'} failed in the last 24 hours.`);
  if (!pushEnabled) add('info', 'Browser push', 'Browser push is not configured (VAPID keys are missing), so users cannot turn it on.');
  if (!mapsEnabled()) add('warning', 'Maps', 'No map provider is configured: nearby-hospital search shows platform hospitals only, without map results or driving times.');
  else if (maps.name === 'osm' && usesPublicOsm()) add('info', 'Maps', 'Maps use the public OpenStreetMap servers, which are meant for development and light use only.');
  if (!verifiedContacts) add('warning', 'Emergency', 'No emergency phone number has been verified yet.');
  if (!rulesReviewed) add('warning', 'Symptom assessment', 'The current symptom assessment rules have not been approved by a clinician.');
  if (!publishedArticles) add('info', 'Health information', 'No health information article has been published yet.');
  if (env.jwtSecretIsEphemeral) add('info', 'Security', 'JWT_ACCESS_SECRET is not set, so a random secret is used and sign-ins are refreshed after each restart (development only).');
  if (!env.RATE_LIMIT_ENABLED) add('warning', 'Security', 'Rate limiting is switched off (RATE_LIMIT_ENABLED=false).');

  const overall = attention.some((a) => a.level === 'critical') ? 'down' : attention.some((a) => a.level === 'warning') ? 'degraded' : 'ok';
  return {
    overall,
    checkedAt: now,
    attention,
    app: {
      name: env.APP_NAME,
      version: pkg.version,
      environment: env.NODE_ENV,
      node: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      timezone: env.DEFAULT_TIMEZONE,
    },
    database,
    jobs,
    notifications: {
      email: { provider: email.name, live: email.live, ...delivery.emailLast24h },
      push: { configured: pushEnabled, subscriptions: delivery.pushSubscriptions, ...delivery.pushLast24h },
    },
    maps: { ...maps, enabled: mapsEnabled() },
    security: { rateLimiting: env.RATE_LIMIT_ENABLED, secureCookies: env.COOKIE_SECURE, sameSite: env.COOKIE_SAMESITE, ephemeralJwtSecret: Boolean(env.jwtSecretIsEphemeral) },
    content: { verifiedEmergencyContacts: verifiedContacts, publishedHealthArticles: publishedArticles, publishedMedicines, symptomRulesReviewed: rulesReviewed },
  };
}

/** Queues a test email to the administrator's own address. */
export async function sendTestEmail(admin) {
  const provider = getEmailProvider();
  const job = await queueEmail(
    admin.email,
    notificationEmail({
      title: `Test email from ${env.APP_NAME}`,
      body: 'This message was sent from the system status page to check that email delivery works. No action is needed.',
    }),
  );
  return { jobId: String(job._id), provider: provider.name, live: provider.live };
}

export async function getJob(id) {
  const job = await Job.findById(id).lean();
  if (!job) throw errors.notFound('Job');
  return serializeJob(job);
}

export async function retryJob(id) {
  const job = await retryFailedJob(id);
  if (!job) throw errors.invalidState('Only a failed job can be retried.');
  return serializeJob(job);
}
