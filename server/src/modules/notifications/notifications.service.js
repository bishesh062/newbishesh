/**
 * notify(): the one function every module calls to tell a user something happened.
 *
 *  - An in-app notification is always stored.
 *  - Email and browser push are queued as background jobs when the user's preferences allow
 *    them, with automatic retries.
 *  - For sensitive notifications (prescriptions, appointments, orders...) the email and push
 *    text is generic unless the user has enabled "show details in notifications".
 */
import { Notification } from './notification.model.js';
import { PushSubscription } from './pushSubscription.model.js';
import { User } from '../users/user.model.js';
import { enqueue, registerJobHandler } from '../jobs/queue.js';
import { getEmailProvider } from './providers/email.provider.js';
import { pushEnabled, sendPush } from './providers/push.provider.js';
import { notificationEmail } from './email.templates.js';
import { errors } from '../../common/errors.js';
import { paginate } from '../../common/utils/pagination.js';
import { logger } from '../../config/logger.js';

const CATEGORY_PREFERENCE = {
  appointment: 'appointmentReminders',
  medication: 'medicationReminders',
  order: 'orderUpdates',
  announcement: 'announcements',
};
const CATEGORY_LABEL = {
  account: 'account',
  appointment: 'appointment',
  prescription: 'prescription',
  order: 'pharmacy order',
  medication: 'medication',
  affiliation: 'hospital affiliation',
  organization: 'organization',
  announcement: 'platform',
};

function channelAllowed(prefs, category, type) {
  const key = CATEGORY_PREFERENCE[category];
  // Appointment status changes are always allowed; only *reminders* follow appointmentReminders.
  if (category === 'appointment' && !type.endsWith('.reminder')) return true;
  return key ? prefs?.[key] !== false : true;
}

export function outwardText(notification, prefs) {
  if (!notification.sensitive || prefs?.showDetailsInNotifications) {
    return { title: notification.title, body: notification.body ?? '' };
  }
  if (notification.preview?.title) return { title: notification.preview.title, body: notification.preview.body ?? '' };
  const label = CATEGORY_LABEL[notification.category] ?? 'account';
  return { title: `You have a new ${label} update`, body: 'Sign in to view the details securely.' };
}

/**
 * @param {string|ObjectId} recipientId
 * @param {{ category, type, title, body?, link?, sensitive?, preview?: { title, body }, dedupeKey?, channels?: ('email'|'push')[] }} input
 */
export async function notify(recipientId, input) {
  const user = await User.findById(recipientId).select('email notificationPreferences status').lean();
  if (!user || user.status !== 'active') return null;
  const prefs = user.notificationPreferences ?? {};
  const channels = input.channels ?? ['email', 'push'];

  let notification;
  try {
    notification = await Notification.create({
      recipient: recipientId,
      category: input.category,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
      sensitive: Boolean(input.sensitive),
      preview: input.preview,
      dedupeKey: input.dedupeKey,
    });
  } catch (err) {
    if (err?.code === 11000 && input.dedupeKey) return null; // already notified
    throw err;
  }

  const allowed = channelAllowed(prefs, input.category, input.type);
  const updates = {};
  if (channels.includes('email') && prefs.email !== false && allowed) {
    await enqueue('notification.email', { notificationId: String(notification._id) }, { dedupeKey: `email:${notification._id}` });
    updates['delivery.email.status'] = 'queued';
  }
  if (channels.includes('push') && prefs.push && allowed && pushEnabled) {
    await enqueue('notification.push', { notificationId: String(notification._id) }, { dedupeKey: `push:${notification._id}` });
    updates['delivery.push.status'] = 'queued';
  }
  if (Object.keys(updates).length) await Notification.updateOne({ _id: notification._id }, { $set: updates });
  return notification;
}

/** Notifies several users (e.g. every pharmacist of a pharmacy). */
export async function notifyMany(recipientIds, input) {
  const unique = [...new Set(recipientIds.map(String))];
  const results = await Promise.allSettled(unique.map((id) => notify(id, { ...input, dedupeKey: input.dedupeKey ? `${input.dedupeKey}:${id}` : undefined })));
  for (const r of results) if (r.status === 'rejected') logger.error({ err: r.reason }, 'notifyMany failed for one recipient');
}

registerJobHandler('notification.email', async ({ notificationId }, job) => {
  const n = await Notification.findById(notificationId).lean();
  if (!n) return;
  const user = await User.findById(n.recipient).select('email notificationPreferences').lean();
  if (!user) return;
  const text = outwardText(n, user.notificationPreferences);
  try {
    await getEmailProvider().send({ to: user.email, ...notificationEmail({ title: text.title, body: text.body, link: n.link }) });
    await Notification.updateOne({ _id: n._id }, { $set: { 'delivery.email.status': 'sent', 'delivery.email.sentAt': new Date(), 'delivery.email.attempts': job.attempts } });
  } catch (err) {
    const final = job.attempts >= job.maxAttempts;
    await Notification.updateOne({ _id: n._id }, { $set: { 'delivery.email.status': final ? 'failed' : 'queued', 'delivery.email.lastError': err.message, 'delivery.email.attempts': job.attempts } });
    throw err;
  }
});

registerJobHandler('notification.push', async ({ notificationId }) => {
  const n = await Notification.findById(notificationId).lean();
  if (!n) return;
  const user = await User.findById(n.recipient).select('notificationPreferences').lean();
  const subs = await PushSubscription.find({ user: n.recipient }).lean();
  if (!subs.length) {
    await Notification.updateOne({ _id: n._id }, { $set: { 'delivery.push.status': 'skipped' } });
    return;
  }
  const text = outwardText(n, user?.notificationPreferences);
  const payload = { title: text.title, body: text.body, url: n.link ?? '/notifications', tag: n.type };
  let delivered = 0;
  let lastError = null;
  for (const sub of subs) {
    try {
      const result = await sendPush(sub, payload);
      if (result.gone) await PushSubscription.deleteOne({ _id: sub._id });
      else {
        delivered += 1;
        await PushSubscription.updateOne({ _id: sub._id }, { $set: { lastSuccessAt: new Date() } });
      }
    } catch (err) {
      lastError = err;
    }
  }
  if (!delivered && lastError) {
    await Notification.updateOne({ _id: n._id }, { $set: { 'delivery.push.status': 'failed', 'delivery.push.lastError': lastError.message } });
    throw lastError;
  }
  await Notification.updateOne({ _id: n._id }, { $set: { 'delivery.push.status': delivered ? 'sent' : 'skipped', 'delivery.push.sentAt': new Date() } });
});

// ----- Reading notifications -----

export function serializeNotification(n) {
  return {
    id: String(n._id),
    category: n.category,
    type: n.type,
    title: n.title,
    body: n.body ?? null,
    link: n.link ?? null,
    read: Boolean(n.readAt),
    createdAt: n.createdAt,
  };
}

export async function listNotifications(userId, { page, limit, unreadOnly }) {
  const filter = { recipient: userId };
  if (unreadOnly) filter.readAt = null;
  const { items, meta } = await paginate(Notification, filter, { page, limit });
  return { items: items.map(serializeNotification), meta };
}

export async function unreadCount(userId) {
  return Notification.countDocuments({ recipient: userId, readAt: null });
}

export async function markRead(userId, notificationId) {
  const res = await Notification.updateOne({ _id: notificationId, recipient: userId }, { $set: { readAt: new Date() } });
  if (!res.matchedCount) throw errors.notFound('Notification');
}

export async function markAllRead(userId) {
  await Notification.updateMany({ recipient: userId, readAt: null }, { $set: { readAt: new Date() } });
}

// ----- Push subscriptions -----

export async function savePushSubscription(userId, { endpoint, keys }, userAgent) {
  if (!pushEnabled) throw errors.serviceUnavailable('Push notifications are not configured on this server', 'PUSH_DISABLED');
  await PushSubscription.findOneAndUpdate(
    { endpoint },
    { $set: { user: userId, keys, userAgent: userAgent?.slice(0, 300) } },
    { upsert: true },
  );
  await User.updateOne({ _id: userId }, { $set: { 'notificationPreferences.push': true } });
}

export async function removePushSubscription(userId, endpoint) {
  await PushSubscription.deleteOne({ user: userId, endpoint });
  if (!(await PushSubscription.exists({ user: userId }))) {
    await User.updateOne({ _id: userId }, { $set: { 'notificationPreferences.push': false } });
  }
}

export async function sendTestPush(userId) {
  if (!pushEnabled) throw errors.serviceUnavailable('Push notifications are not configured on this server', 'PUSH_DISABLED');
  return notify(userId, { category: 'account', type: 'push.test', title: 'Test notification', body: 'Push notifications are working on this device.', channels: ['push'] });
}
