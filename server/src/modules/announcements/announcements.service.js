/**
 * Announcements: the active ones a viewer should see, administrator management, and the
 * background "fan-out" that sends a published announcement as a notification in batches.
 */
import mongoose from 'mongoose';
import { Announcement, ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_SEVERITIES } from './announcement.model.js';
import { Membership } from '../organizations/membership.model.js';
import { User } from '../users/user.model.js';
import { Notification } from '../notifications/notification.model.js';
import { notify } from '../notifications/notifications.service.js';
import { enqueue, registerJobHandler, rescheduleJobs } from '../jobs/queue.js';
import { errors } from '../../common/errors.js';
import { escapeRegex, paginate } from '../../common/utils/pagination.js';
import { ROLES } from '../../common/permissions.js';

const FANOUT_JOB = 'announcement.fanout';
const BATCH = 200;
const fanoutKey = (id) => `announcement:${id}:fanout`;
const AUDIENCE_LABELS = Object.fromEntries(ANNOUNCEMENT_AUDIENCES.map((a) => [a.key, a.label]));
const SEVERITY_LABELS = Object.fromEntries(ANNOUNCEMENT_SEVERITIES.map((s) => [s.key, s.label]));

export function serializeAnnouncement(a, { admin = false } = {}) {
  const base = {
    id: String(a._id),
    title: a.title,
    body: a.body,
    severity: a.severity,
    severityLabel: SEVERITY_LABELS[a.severity],
    startsAt: a.startsAt ?? null,
    endsAt: a.endsAt ?? null,
    publishedAt: a.publishedAt ?? null,
  };
  if (!admin) return base;
  return {
    ...base,
    audience: a.audience,
    audienceLabel: AUDIENCE_LABELS[a.audience],
    status: a.status,
    notifyUsers: Boolean(a.notifyUsers),
    fanout: { status: a.fanout?.status ?? 'not_requested', recipients: a.fanout?.recipients ?? 0, completedAt: a.fanout?.completedAt ?? null },
    archivedAt: a.archivedAt ?? null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

/** Audiences a viewer belongs to (visitors only see "everyone"). */
async function audiencesFor(auth) {
  if (!auth) return ['everyone'];
  const list = ['everyone', 'signed_in'];
  if (auth.roles.includes(ROLES.PATIENT)) list.push('patients');
  if (auth.roles.includes(ROLES.DOCTOR)) list.push('doctors');
  if (await Membership.exists({ user: auth.userId, status: 'active' })) list.push('organization_staff');
  return list;
}

export async function activeFor(auth, now = new Date()) {
  const items = await Announcement.find({
    status: 'published',
    audience: { $in: await audiencesFor(auth) },
    startsAt: { $lte: now },
    $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
  })
    .sort({ startsAt: -1 })
    .limit(5)
    .lean();
  return items.map((a) => serializeAnnouncement(a));
}

// ----- Administration -----

async function getAnnouncement(id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Announcement');
  const a = await Announcement.findById(id).lean();
  if (!a) throw errors.notFound('Announcement');
  return a;
}

export async function adminList({ status, q, page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (q) filter.title = new RegExp(escapeRegex(q), 'i');
  const { items, meta } = await paginate(Announcement, filter, { page, limit, sort: { updatedAt: -1 } });
  return { items: items.map((a) => serializeAnnouncement(a, { admin: true })), meta };
}

export async function create(adminId, input) {
  const a = await Announcement.create({ ...input, status: 'draft', createdBy: adminId, updatedBy: adminId });
  return a.toObject();
}

export async function update(adminId, id, input) {
  const a = await getAnnouncement(id);
  if (a.status === 'archived') throw errors.invalidState('An archived announcement cannot be changed.');
  if (a.status === 'published' && input.audience !== a.audience && a.fanout?.status !== 'not_requested') {
    throw errors.invalidState('The audience cannot change after the announcement was sent as a notification.');
  }
  const set = { ...input, updatedBy: adminId };
  const unset = {};
  for (const key of ['startsAt', 'endsAt']) {
    if (input[key] === undefined) {
      delete set[key];
      unset[key] = 1;
    }
  }
  if (a.status === 'published' && !set.startsAt) set.startsAt = a.startsAt; // keep it live
  if (set.startsAt) delete unset.startsAt;
  const updated = await Announcement.findOneAndUpdate({ _id: a._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after' }).lean();
  if (updated.status === 'published' && updated.fanout?.status === 'queued' && updated.startsAt?.getTime() !== a.startsAt?.getTime()) {
    // The notification goes out when the announcement starts: follow the new start time.
    const now = new Date();
    await rescheduleJobs(FANOUT_JOB, { announcementId: String(a._id), afterId: { $exists: false } }, updated.startsAt > now ? updated.startsAt : now);
  }
  return updated;
}

export async function publish(adminId, id, { notifyUsers }, now = new Date()) {
  const a = await getAnnouncement(id);
  if (a.status !== 'draft') throw errors.invalidState('Only a draft can be published.');
  if (a.endsAt && a.endsAt <= now) throw errors.validation([{ path: 'endsAt', message: 'The end time has already passed.' }]);
  const published = await Announcement.findOneAndUpdate(
    { _id: a._id, status: 'draft' },
    {
      $set: {
        status: 'published',
        publishedAt: now,
        publishedBy: adminId,
        startsAt: a.startsAt ?? now,
        notifyUsers,
        'fanout.status': notifyUsers ? 'queued' : 'not_requested',
      },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!published) throw errors.conflict('This announcement was changed at the same time. Please reload it.', 'STALE_ANNOUNCEMENT');
  if (notifyUsers) {
    // Sent when the announcement starts (now, or at its scheduled start).
    await enqueue(FANOUT_JOB, { announcementId: String(a._id) }, { runAt: published.startsAt > now ? published.startsAt : now, dedupeKey: fanoutKey(a._id) });
  }
  return published;
}

export async function archive(adminId, id) {
  const a = await getAnnouncement(id);
  if (a.status !== 'published') throw errors.invalidState('Only a published announcement can be archived.');
  const set = { status: 'archived', archivedAt: new Date(), archivedBy: adminId };
  if (a.fanout?.status === 'queued') set['fanout.status'] = 'cancelled';
  return Announcement.findOneAndUpdate({ _id: a._id, status: 'published' }, { $set: set }, { returnDocument: 'after' }).lean();
}

export async function remove(id) {
  const a = await getAnnouncement(id);
  if (a.status !== 'draft') throw errors.invalidState('Only drafts can be deleted. Archive a published announcement instead.');
  await Announcement.deleteOne({ _id: a._id, status: 'draft' });
  return a;
}

// ----- Notification fan-out (background job, in batches, safe to retry) -----

async function recipientFilter(audience, afterId) {
  const filter = { status: 'active', 'notificationPreferences.announcements': { $ne: false } };
  if (audience === 'patients') filter.roles = ROLES.PATIENT;
  if (audience === 'doctors') filter.roles = ROLES.DOCTOR;
  const and = [];
  if (audience === 'organization_staff') and.push({ _id: { $in: await Membership.distinct('user', { status: 'active' }) } });
  if (afterId) and.push({ _id: { $gt: new mongoose.Types.ObjectId(afterId) } });
  return and.length ? { ...filter, $and: and } : filter;
}

registerJobHandler(FANOUT_JOB, async ({ announcementId, afterId }) => {
  const a = await Announcement.findById(announcementId).lean();
  if (!a || a.status !== 'published' || a.fanout?.status !== 'queued') return; // archived or already done
  if (!afterId && a.startsAt > new Date()) {
    // The start was moved later after publishing (and this job was already running): wait for it.
    await enqueue(FANOUT_JOB, { announcementId }, { runAt: a.startsAt, dedupeKey: `${fanoutKey(a._id)}:${a.startsAt.getTime()}` });
    return;
  }
  const batch = await User.find(await recipientFilter(a.audience, afterId)).sort({ _id: 1 }).limit(BATCH).select('_id').lean();
  for (const u of batch) {
    await notify(u._id, {
      category: 'announcement',
      type: 'announcement.published',
      title: a.title,
      body: a.body.slice(0, 1000),
      dedupeKey: `announcement:${a._id}:${u._id}`,
    });
  }
  if (batch.length === BATCH) {
    const last = String(batch[batch.length - 1]._id);
    await enqueue(FANOUT_JOB, { announcementId, afterId: last }, { dedupeKey: `announcement:${a._id}:after:${last}` });
    return;
  }
  const recipients = await Notification.countDocuments({ type: 'announcement.published', dedupeKey: { $regex: `^announcement:${a._id}:` } });
  await Announcement.updateOne({ _id: a._id }, { $set: { 'fanout.status': 'done', 'fanout.recipients': recipients, 'fanout.completedAt': new Date() } });
});
