/**
 * Mounts every module's router under /api. Adding a module = one line here.
 */
import { Router } from 'express';
import { authenticate } from './common/middleware/auth.js';
import { isDatabaseConnected } from './config/db.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { meRouter } from './modules/users/users.routes.js';
import { organizationsRouter, membershipsRouter } from './modules/organizations/organizations.routes.js';
import { filesRouter } from './modules/files/files.routes.js';
import { metaRouter } from './modules/meta.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { expensesRouter } from './modules/expenses/expenses.routes.js';
import { medicationsRouter } from './modules/medications/medications.routes.js';
import { healthContentRouter } from './modules/content/content.routes.js';
import { announcementsRouter } from './modules/announcements/announcements.routes.js';
import { practitionersRouter } from './modules/practitioners/practitioners.routes.js';
import { patientsRouter } from './modules/patients/patients.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { orgAffiliationsRouter } from './modules/affiliations/affiliations.routes.js';
import { symptomsRouter } from './modules/symptoms/symptoms.routes.js';
import { emergencyRouter } from './modules/emergency/emergency.routes.js';
import { appointmentsRouter, orgAppointmentsRouter } from './modules/appointments/appointments.routes.js';
import { consultationRouter } from './modules/consultations/consultations.routes.js';
import { appointmentPrescriptionsRouter, prescriptionsRouter } from './modules/prescriptions/prescriptions.routes.js';
import { hospitalsRouter, pharmaciesRouter } from './modules/directory/directory.routes.js';
import { mapsRouter } from './modules/maps/maps.routes.js';
import { medicinesRouter } from './modules/medicines/medicines.routes.js';
import { orgInventoryRouter } from './modules/inventory/inventory.routes.js';
import { orgOrdersRouter, orgReportsRouter } from './modules/orders/orders.routes.js';

export function buildApiRouter() {
  const api = Router();

  api.get('/health', (req, res) => {
    const db = isDatabaseConnected();
    res.status(db ? 200 : 503).json({
      status: db ? 'ok' : 'degraded',
      database: db ? 'up' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    });
  });

  api.use('/meta', metaRouter);
  api.use('/auth', authRouter);
  api.use('/me', meRouter);
  api.use('/organizations/:orgId/affiliations', authenticate, orgAffiliationsRouter);
  api.use('/organizations/:orgId/appointments', authenticate, orgAppointmentsRouter);
  api.use('/organizations/:orgId/inventory', authenticate, orgInventoryRouter);
  api.use('/organizations/:orgId/orders', authenticate, orgOrdersRouter);
  api.use('/organizations/:orgId/reports', authenticate, orgReportsRouter);
  api.use('/organizations', organizationsRouter);
  api.use('/memberships', membershipsRouter);
  api.use('/files', filesRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/doctors', practitionersRouter);
  api.use('/patients', patientsRouter);
  api.use('/admin', adminRouter);
  api.use('/symptoms', symptomsRouter);
  api.use('/emergency', emergencyRouter);
  api.use('/maps', mapsRouter);
  api.use('/hospitals', hospitalsRouter);
  api.use('/pharmacies', pharmaciesRouter);
  api.use('/medicines', medicinesRouter);
  api.use('/health-content', healthContentRouter);
  api.use('/announcements', announcementsRouter);
  api.use('/appointments/:id/consultation', authenticate, consultationRouter);
  api.use('/appointments/:id/prescriptions', authenticate, appointmentPrescriptionsRouter);
  api.use('/appointments', authenticate, appointmentsRouter);
  api.use('/prescriptions', authenticate, prescriptionsRouter);
  api.use('/expenses', authenticate, expensesRouter);
  api.use('/medications', authenticate, medicationsRouter);

  return api;
}
