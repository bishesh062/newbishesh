import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { phone, requiredText } from '../../common/validation.js';
import * as usersService from './users.service.js';
import { exportPersonalData } from './dataExport.service.js';
import { dataExportLimiter } from '../../common/middleware/rateLimit.js';
import { recordAudit } from '../audit/audit.service.js';

export const meRouter = Router();
meRouter.use(authenticate);

const updateAccountSchema = z
  .object({
    name: requiredText(120, 'Full name').optional(),
    phone: phone.optional(),
    timezone: z
      .string()
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, 'Unknown time zone')
      .optional(),
    locale: z.enum(['en', 'ne']).optional(),
  })
  .refine((o) => Object.keys(o).length > 0, 'Nothing to update');

const preferencesSchema = z
  .object({
    email: z.boolean(),
    push: z.boolean(),
    sms: z.boolean(),
    appointmentReminders: z.boolean(),
    medicationReminders: z.boolean(),
    orderUpdates: z.boolean(),
    announcements: z.boolean(),
    showDetailsInNotifications: z.boolean(),
  })
  .partial();

meRouter.get('/', async (req, res) => {
  res.json({ data: await usersService.getAccountOverview(req.auth.userId) });
});

meRouter.patch('/', validate({ body: updateAccountSchema }), async (req, res) => {
  res.json({ data: await usersService.updateAccount(req.auth.userId, req.body) });
});

meRouter.put('/notification-preferences', validate({ body: preferencesSchema }), async (req, res) => {
  res.json({ data: await usersService.updateNotificationPreferences(req.auth.userId, req.body) });
});

/** "Download my data": the person's own records as one JSON file (see dataExport.service.js). */
meRouter.get('/export', dataExportLimiter, async (req, res) => {
  const data = await exportPersonalData(req.auth.userId);
  await recordAudit(req, { action: 'user.data_export', resourceType: 'user', resourceId: req.auth.userId, subjectPatient: req.auth.userId });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="my-health-data-${data.about.generatedAt.slice(0, 10)}.json"`);
  res.json(data);
});
