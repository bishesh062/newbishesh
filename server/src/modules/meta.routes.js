/**
 * Public reference data the web client needs to build forms and filters, so lists such as
 * provinces/districts and specialisations are defined only once (on the server).
 */
import { Router } from 'express';
import { NEPAL_PROVINCES } from '../common/nepal.js';
import { MEMBERSHIP_ROLES, ORG_TYPE_PERMISSIONS } from '../common/permissions.js';
import { activeNames as activeSpecializations } from './specializations/specializations.service.js';
import { env } from '../config/env.js';
import { providerInfo } from './maps/maps.service.js';
import { EXPENSE_CATEGORIES } from './expenses/expense.model.js';
import { AUDIENCES, HEALTH_TOPICS, SEEK_CARE_REQUIRED } from './content/healthArticle.model.js';
import { ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_SEVERITIES } from './announcements/announcement.model.js';

export const metaRouter = Router();

metaRouter.get('/', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300'); // the specialisation list can change
  res.json({
    data: {
      country: 'NP',
      currency: env.DEFAULT_CURRENCY,
      timezone: env.DEFAULT_TIMEZONE,
      provinces: NEPAL_PROVINCES,
      specializations: await activeSpecializations(),
      membershipRoles: Object.fromEntries(
        Object.entries(MEMBERSHIP_ROLES).map(([type, roles]) => [
          type,
          Object.entries(roles).map(([key, r]) => ({ key, label: r.label, permissions: r.permissions })),
        ]),
      ),
      orgPermissions: ORG_TYPE_PERMISSIONS,
      maxUploadMb: env.MAX_UPLOAD_MB,
      expenseCategories: Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => ({ key, label })),
      healthTopics: HEALTH_TOPICS.map((t) => ({ ...t, seekCareRequired: SEEK_CARE_REQUIRED.includes(t.key) })),
      healthAudiences: AUDIENCES,
      announcementAudiences: ANNOUNCEMENT_AUDIENCES,
      announcementSeverities: ANNOUNCEMENT_SEVERITIES,
      features: {
        maps: providerInfo(),
        push: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
        vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null,
        email: env.EMAIL_PROVIDER,
        emailIsLive: ['smtp', 'resend'].includes(env.EMAIL_PROVIDER),
      },
    },
  });
});
