import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { objectId, paginationQuery } from '../../common/validation.js';
import * as service from './notifications.service.js';

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  validate({ query: paginationQuery.extend({ unreadOnly: z.enum(['true', 'false']).optional().transform((v) => v === 'true') }) }),
  async (req, res) => {
    const { items, meta } = await service.listNotifications(req.auth.userId, req.query);
    res.json({ data: items, meta });
  },
);

notificationsRouter.get('/unread-count', async (req, res) => {
  res.json({ data: { count: await service.unreadCount(req.auth.userId) } });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await service.markAllRead(req.auth.userId);
  res.status(204).end();
});

notificationsRouter.post('/:id/read', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
  await service.markRead(req.auth.userId, req.params.id);
  res.status(204).end();
});

const subscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith('https://'), 'Push endpoints must use HTTPS'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
  expirationTime: z.number().nullable().optional(),
});

notificationsRouter.post('/push-subscriptions', validate({ body: subscriptionSchema }), async (req, res) => {
  await service.savePushSubscription(req.auth.userId, req.body, req.get('user-agent'));
  res.status(201).json({ data: { subscribed: true } });
});

notificationsRouter.delete('/push-subscriptions', validate({ body: z.object({ endpoint: z.string().max(1000) }) }), async (req, res) => {
  await service.removePushSubscription(req.auth.userId, req.body.endpoint);
  res.status(204).end();
});

notificationsRouter.post('/push-subscriptions/test', async (req, res) => {
  await service.sendTestPush(req.auth.userId);
  res.status(202).json({ data: { queued: true } });
});
