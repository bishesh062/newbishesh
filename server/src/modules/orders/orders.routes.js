/**
 * /api/patients/me/orders                 — the signed-in patient's orders
 * /api/organizations/:orgId/orders        — a pharmacy's incoming orders (staff only)
 * /api/organizations/:orgId/reports       — pharmacy reports
 */
import { Router } from 'express';
import { DateTime } from 'luxon';
import { requireVerifiedEmail } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { errors } from '../../common/errors.js';
import { PERMISSIONS as P } from '../../common/permissions.js';
import { orgAccess, requireVerifiedOrg } from '../organizations/orgAccess.middleware.js';
import { recordAudit } from '../audit/audit.service.js';
import { env } from '../../config/env.js';
import * as service from './orders.service.js';
import * as v from './orders.validators.js';

// ----- Patient (mounted under /patients/me, which requires the patient role) -----

export const patientOrdersRouter = Router();

patientOrdersRouter.get('/', validate({ query: v.patientListQuery }), async (req, res) => {
  const { items, meta } = await service.listForPatient(req.auth.userId, req.query);
  res.json({ data: items, meta });
});

patientOrdersRouter.post('/', requireVerifiedEmail, validate({ body: v.createOrderSchema }), async (req, res) => {
  const order = await service.createOrder(req.auth.userId, req.body);
  await recordAudit(req, {
    action: 'order.create',
    resourceType: 'pharmacy_order',
    resourceId: order.id,
    organization: order.pharmacy.id,
    subjectPatient: req.auth.userId,
    metadata: { prescriptionShared: Boolean(order.prescriptionId) },
  });
  res.status(201).json({ data: order });
});

patientOrdersRouter.get('/:id', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.getForPatient(req.auth.userId, req.params.id) });
});

patientOrdersRouter.post('/:id/confirm', validate({ params: v.idParams }), async (req, res) => {
  res.json({ data: await service.confirmByPatient(req.auth.userId, req.params.id) });
});

patientOrdersRouter.post('/:id/cancel', validate({ params: v.idParams, body: v.cancelSchema }), async (req, res) => {
  res.json({ data: await service.cancelByPatient(req.auth.userId, req.params.id, req.body) });
});

// ----- Pharmacy staff -----

export const orgOrdersRouter = Router({ mergeParams: true });
const pharmacy = { types: ['pharmacy'] };

orgOrdersRouter.get('/', orgAccess(P.PHARMACY_ORDERS_VIEW, pharmacy), validate({ query: v.orgListQuery }), async (req, res) => {
  const { items, meta } = await service.listForPharmacy(req.org._id, req.query);
  res.json({ data: items, meta });
});

async function respondWithOrder(req, res) {
  const { order, data } = await service.getForPharmacy(req.org._id, req.params.id);
  if (order.prescription) {
    await recordAudit(req, {
      action: 'prescription.view',
      resourceType: 'prescription',
      resourceId: order.prescription,
      organization: req.org._id,
      subjectPatient: order.patient,
      metadata: { basis: 'pharmacy_order', orderId: String(order._id) },
    });
  }
  res.json({ data });
}

orgOrdersRouter.get('/:id', orgAccess(P.PHARMACY_ORDERS_VIEW, pharmacy), validate({ params: v.orgOrderParams }), respondWithOrder);

orgOrdersRouter.post(
  '/:id/quote',
  orgAccess(P.PHARMACY_ORDERS_PROCESS, pharmacy),
  requireVerifiedOrg,
  validate({ params: v.orgOrderParams, body: v.quoteSchema }),
  async (req, res) => {
    const order = await service.quote(req.org, req.auth.userId, req.params.id, req.body);
    await recordAudit(req, { action: 'order.quote', resourceType: 'pharmacy_order', resourceId: order._id, organization: req.org._id, subjectPatient: order.patient, metadata: { total: order.totalMinor } });
    await respondWithOrder(req, res);
  },
);

orgOrdersRouter.post(
  '/:id/status',
  orgAccess(P.PHARMACY_ORDERS_PROCESS, pharmacy),
  requireVerifiedOrg,
  validate({ params: v.orgOrderParams, body: v.advanceSchema }),
  async (req, res) => {
    const order = await service.advance(req.org, req.auth.userId, req.params.id, req.body);
    await recordAudit(req, { action: `order.${req.body.status}`, resourceType: 'pharmacy_order', resourceId: order._id, organization: req.org._id, subjectPatient: order.patient });
    await respondWithOrder(req, res);
  },
);

orgOrdersRouter.post(
  '/:id/dispense',
  orgAccess(P.PHARMACY_ORDERS_DISPENSE, pharmacy),
  requireVerifiedOrg,
  validate({ params: v.orgOrderParams, body: v.dispenseSchema }),
  async (req, res) => {
    const order = await service.dispense(req.org, req.auth.userId, req.params.id, req.body);
    await recordAudit(req, {
      action: 'order.dispense',
      resourceType: 'pharmacy_order',
      resourceId: order._id,
      organization: req.org._id,
      subjectPatient: order.patient,
      metadata: { lines: order.lines.length, amountPaid: order.amountPaidMinor, prescriptionId: order.prescription ? String(order.prescription) : null },
    });
    await respondWithOrder(req, res);
  },
);

orgOrdersRouter.post(
  '/:id/reject',
  orgAccess(P.PHARMACY_ORDERS_PROCESS, pharmacy),
  validate({ params: v.orgOrderParams, body: v.rejectSchema }),
  async (req, res) => {
    const order = await service.reject(req.org, req.auth.userId, req.params.id, req.body);
    await recordAudit(req, { action: 'order.reject', resourceType: 'pharmacy_order', resourceId: order._id, organization: req.org._id, subjectPatient: order.patient });
    await respondWithOrder(req, res);
  },
);

// ----- Reports -----

export const orgReportsRouter = Router({ mergeParams: true });

orgReportsRouter.get('/summary', orgAccess(P.PHARMACY_REPORTS_VIEW, pharmacy), validate({ query: v.reportQuery }), async (req, res) => {
  const zone = env.DEFAULT_TIMEZONE;
  const today = DateTime.now().setZone(zone).startOf('day');
  const from = req.query.from ? DateTime.fromISO(req.query.from, { zone }) : today.minus({ days: 29 });
  const to = (req.query.to ? DateTime.fromISO(req.query.to, { zone }) : today).plus({ days: 1 }); // inclusive end date
  if (!from.isValid || !to.isValid || from >= to) throw errors.validation([{ path: 'from', message: 'Choose a valid date range.' }]);
  if (to.diff(from, 'days').days > 366) throw errors.validation([{ path: 'from', message: 'The range can be at most one year.' }]);
  res.json({ data: await service.reportSummary(req.org._id, { from: from.toJSDate(), to: to.toJSDate() }) });
});
