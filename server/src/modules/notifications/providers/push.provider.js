/**
 * Web Push (VAPID) delivery. Disabled unless VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set.
 */
import * as webpush from 'web-push';
import { env } from '../../../config/env.js';

export const pushEnabled = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

if (pushEnabled) {
  webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
}

/** Sends one push message. Resolves { gone: true } when the subscription no longer exists. */
export async function sendPush(subscription, payload) {
  if (!pushEnabled) throw new Error('Push notifications are not configured');
  try {
    await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys },
      JSON.stringify(payload),
      { TTL: 3600, urgency: payload.urgency ?? 'normal' },
    );
    return { gone: false };
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 410) return { gone: true };
    throw err;
  }
}
