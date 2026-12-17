/**
 * Pharmacy orders: a patient asks a verified pharmacy for medicines (optionally attaching one of
 * their prescriptions), the pharmacy quotes from its inventory, the patient confirms, and a
 * pharmacist dispenses. Status changes are conditional updates, so two people acting at once
 * cannot both succeed; stock is removed only at dispensing, all or nothing.
 */
import mongoose from 'mongoose';
import { OPEN_STATUSES, PharmacyOrder } from './pharmacyOrder.model.js';
import { Organization } from '../organizations/organization.model.js';
import { PharmacyDetails } from '../organizations/pharmacyDetails.model.js';
import { Membership } from '../organizations/membership.model.js';
import { StockMovement } from '../inventory/inventory.model.js';
import * as inventory from '../inventory/inventory.service.js';
import { Prescription } from '../prescriptions/prescription.model.js';
import { hydratePrescriptions, verifyIntegrity } from '../prescriptions/prescriptions.service.js';
import { User } from '../users/user.model.js';
import { effectivePermissions } from '../users/users.service.js';
import { notify, notifyMany } from '../notifications/notifications.service.js';
import { registerPeriodicTask } from '../jobs/queue.js';
import { licenseExpired } from '../directory/directory.service.js';
import { errors } from '../../common/errors.js';
import { EVENTS, emitEvent } from '../../common/events.js';
import { ORG_TYPES, PERMISSIONS, VERIFICATION_STATUS } from '../../common/permissions.js';
import { escapeRegex, paginate } from '../../common/utils/pagination.js';
import { referenceCode } from '../../common/utils/crypto.js';
import { fromMinor } from '../../common/utils/money.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { expiryCutoff } from '../../common/validation.js';

export const MAX_OPEN_ORDERS = 10;
export const REQUEST_TIMEOUT_HOURS = 72;
const HOUR_MS = 3_600_000;

// ----- Serialisation -----

function serializeLine(l) {
  return {
    inventoryItemId: String(l.inventoryItem),
    medicineId: String(l.medicine),
    name: l.name,
    brandName: l.brandName ?? null,
    unit: l.unit ?? null,
    quantity: l.quantity,
    unitPrice: fromMinor(l.unitPriceMinor),
    lineTotal: fromMinor(l.lineTotalMinor),
    requiresPrescription: Boolean(l.requiresPrescription),
    prescriptionLine: l.prescriptionLine ?? null,
  };
}

export function serializeOrder(o, { view = 'patient', pharmacy, patient, prescription, otherDispensings } = {}) {
  const out = {
    id: String(o._id),
    referenceCode: o.referenceCode,
    status: o.status,
    fulfilment: o.fulfilment,
    deliveryAddress: o.fulfilment === 'delivery' ? o.deliveryAddress ?? null : null,
    contactPhone: o.contactPhone ?? null,
    patientNote: o.patientNote ?? null,
    requestedItems: (o.requestedItems ?? []).map((r) => ({ inventoryItemId: String(r.inventoryItem), medicineId: String(r.medicine), name: r.name, quantity: r.quantity })),
    lines: (o.lines ?? []).map(serializeLine),
    unavailable: (o.unavailable ?? []).map((u) => ({ prescriptionLine: u.prescriptionLine ?? null, name: u.name ?? null, note: u.note ?? null })),
    subtotal: fromMinor(o.subtotalMinor),
    deliveryFee: fromMinor(o.deliveryFeeMinor ?? 0),
    total: fromMinor(o.totalMinor),
    pharmacyNote: o.pharmacyNote ?? null,
    quotedAt: o.quotedAt ?? null,
    quoteExpiresAt: o.quoteExpiresAt ?? null,
    confirmedAt: o.confirmedAt ?? null,
    preparingAt: o.preparingAt ?? null,
    readyAt: o.readyAt ?? null,
    dispensedAt: o.dispensedAt ?? null,
    dispensedByName: o.dispensedByName ?? null,
    amountPaid: fromMinor(o.amountPaidMinor),
    cancelledAt: o.cancelledAt ?? null,
    cancelReason: o.cancelReason ?? null,
    rejectedAt: o.rejectedAt ?? null,
    rejectReason: o.rejectReason ?? null,
    expiredAt: o.expiredAt ?? null,
    prescriptionId: o.prescription ? String(o.prescription) : null,
    pharmacy: pharmacy
      ? {
          id: String(pharmacy._id),
          name: pharmacy.name,
          phone: pharmacy.contact?.phone ?? null,
          address: { line1: pharmacy.address?.line1 ?? null, ward: pharmacy.address?.ward ?? null, municipality: pharmacy.address?.municipality ?? null, district: pharmacy.address?.district ?? null },
          location: pharmacy.location?.coordinates?.length === 2 ? { lat: pharmacy.location.coordinates[1], lng: pharmacy.location.coordinates[0] } : null,
        }
      : { id: String(o.pharmacy) },
    history: (o.history ?? []).map((h) => ({ status: h.status, at: h.at, note: h.note ?? null })),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    isDemoData: Boolean(o.isSeedData),
  };
  if (view === 'pharmacy') {
    out.patient = patient ? { id: String(patient._id), name: patient.name } : { id: String(o.patient) };
    if (prescription !== undefined) out.prescription = prescription;
    if (otherDispensings) out.otherDispensings = otherDispensings;
  }
  if (view === 'patient' && prescription) out.prescription = { id: prescription.id, referenceCode: prescription.referenceCode, version: prescription.version, status: prescription.status };
  return out;
}

async function withPharmacies(orders) {
  const ids = [...new Set(orders.map((o) => String(o.pharmacy)))];
  const orgs = await Organization.find({ _id: { $in: ids } }).select('name contact address location').lean();
  return new Map(orgs.map((o) => [String(o._id), o]));
}

async function withPatients(orders) {
  const users = await User.find({ _id: { $in: orders.map((o) => o.patient) } }).select('name').lean();
  return new Map(users.map((u) => [String(u._id), u]));
}

// ----- Rules shared by several steps -----

/** A prescription can be used for an order only while it is current, valid and unaltered. */
export function assertPrescriptionUsable(p, now = new Date()) {
  if (!p) throw errors.notFound('Prescription');
  if (p.status === 'revoked') throw errors.conflict('This prescription was cancelled by the doctor and cannot be used.', 'PRESCRIPTION_REVOKED');
  if (p.status === 'superseded') throw errors.conflict('The doctor has issued a newer version of this prescription. Use the latest version.', 'PRESCRIPTION_SUPERSEDED');
  if (new Date(p.validUntil) < now) throw errors.conflict('This prescription has expired. Ask your doctor for a new one.', 'PRESCRIPTION_EXPIRED');
  if (!verifyIntegrity(p)) throw errors.conflict('This prescription failed its integrity check and cannot be used. Contact support.', 'PRESCRIPTION_INTEGRITY');
}

/** Members of a pharmacy who may see its orders. */
async function staffWith(orgId, permission) {
  const memberships = await Membership.find({ organization: orgId, status: 'active' }).lean();
  return memberships.filter((m) => effectivePermissions(m, ORG_TYPES.PHARMACY).includes(permission)).map((m) => m.user);
}

async function notifyPharmacy(orgId, order, { type, title, body }) {
  const recipients = await staffWith(orgId, PERMISSIONS.PHARMACY_ORDERS_VIEW);
  await notifyMany(recipients, {
    category: 'order',
    type,
    title,
    body,
    link: `/org/${orgId}/orders/${order._id}`,
    sensitive: true,
    dedupeKey: `order:${order._id}:${type}`,
  });
}

async function notifyPatient(order, { type, title, body }) {
  await notify(order.patient, { category: 'order', type, title, body, link: `/patient/orders/${order._id}`, sensitive: true, dedupeKey: `order:${order._id}:${type}` });
}

function stateError(order, action) {
  return errors.invalidState(`This order is ${order.status} and cannot be ${action}.`);
}

// ----- Patient -----

export async function createOrder(patientId, input) {
  const { pharmacyId, prescriptionId, items = [], fulfilment, deliveryAddress, contactPhone, note } = input;
  const pharmacy = await Organization.findOne({ _id: pharmacyId, type: ORG_TYPES.PHARMACY, verificationStatus: VERIFICATION_STATUS.VERIFIED }).lean();
  if (!pharmacy) throw errors.notFound('Pharmacy');
  const details = await PharmacyDetails.findOne({ organization: pharmacy._id }).lean();
  if (licenseExpired(details)) throw errors.conflict('This pharmacy cannot take orders at the moment.', 'PHARMACY_UNAVAILABLE');
  if (fulfilment === 'delivery' && !details?.homeDelivery) {
    throw errors.validation([{ path: 'fulfilment', message: 'This pharmacy does not offer home delivery. Choose pickup.' }]);
  }
  if (!prescriptionId && !items.length) {
    throw errors.validation([{ path: 'items', message: 'Attach a prescription or choose at least one product.' }]);
  }
  const open = await PharmacyOrder.countDocuments({ patient: patientId, status: { $in: OPEN_STATUSES } });
  if (open >= MAX_OPEN_ORDERS) throw errors.conflict('You have too many open orders. Complete or cancel some first.', 'TOO_MANY_OPEN_ORDERS');

  let prescription = null;
  if (prescriptionId) {
    prescription = await Prescription.findOne({ _id: prescriptionId, patient: patientId }).lean();
    assertPrescriptionUsable(prescription);
    const duplicate = await PharmacyOrder.findOne({ patient: patientId, prescription: prescription._id, status: { $in: OPEN_STATUSES } }).select('referenceCode').lean();
    if (duplicate) {
      throw errors.conflict(`You already have an open order (${duplicate.referenceCode}) for this prescription. Cancel it before ordering elsewhere.`, 'PRESCRIPTION_ALREADY_ORDERED');
    }
  }

  const requestedItems = [];
  if (items.length) {
    const available = await inventory.itemsForQuote(pharmacy._id, items.map((i) => i.inventoryItemId));
    items.forEach((it, idx) => {
      const inv = available.get(it.inventoryItemId);
      const path = `items.${idx}.inventoryItemId`;
      if (!inv || !inv.active || inv.medicineStatus !== 'published') throw errors.validation([{ path, message: 'This product is not available at this pharmacy.' }]);
      if (inv.controlled) throw errors.validation([{ path, message: `${inv.medicineName} is a controlled medicine and cannot be ordered online. Visit the pharmacy with your original prescription.` }]);
      if (inv.requiresPrescription) throw errors.validation([{ path, message: `${inv.medicineName} needs a prescription. Attach your prescription instead.` }]);
      requestedItems.push({ inventoryItem: inv._id, medicine: inv.medicine, name: [inv.medicineName, inv.brandName && `(${inv.brandName})`].filter(Boolean).join(' '), quantity: it.quantity });
    });
  }

  const order = await PharmacyOrder.create({
    referenceCode: referenceCode('ORD'),
    patient: patientId,
    pharmacy: pharmacy._id,
    prescription: prescription?._id,
    fulfilment,
    deliveryAddress: fulfilment === 'delivery' ? deliveryAddress : undefined,
    contactPhone,
    patientNote: note,
    requestedItems,
    history: [{ status: 'requested', by: patientId }],
  });
  await notifyPharmacy(pharmacy._id, order, { type: 'order.requested', title: 'New order request', body: `Order ${order.referenceCode} is waiting for a quote.` });
  return serializeOrder(order.toObject(), { pharmacy });
}

export async function listForPatient(patientId, { status, page = 1, limit = 20 }) {
  const filter = { patient: patientId };
  if (status === 'open') filter.status = { $in: OPEN_STATUSES };
  else if (status === 'closed') filter.status = { $nin: OPEN_STATUSES };
  else if (status) filter.status = status;
  const { items, meta } = await paginate(PharmacyOrder, filter, { page, limit, sort: { createdAt: -1 } });
  const pharmacies = await withPharmacies(items);
  return { items: items.map((o) => serializeOrder(o, { pharmacy: pharmacies.get(String(o.pharmacy)) })), meta };
}

async function findForPatient(patientId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Order');
  const order = await PharmacyOrder.findOne({ _id: id, patient: patientId }).lean();
  if (!order) throw errors.notFound('Order');
  return order;
}

export async function getForPatient(patientId, id) {
  const order = await findForPatient(patientId, id);
  const [pharmacy, prescription] = await Promise.all([
    Organization.findById(order.pharmacy).select('name contact address location').lean(),
    order.prescription ? Prescription.findById(order.prescription).lean() : null,
  ]);
  return serializeOrder(order, { pharmacy, prescription: prescription ? await hydratePrescriptions(prescription) : undefined });
}

export async function confirmByPatient(patientId, id) {
  const now = new Date();
  const updated = await PharmacyOrder.findOneAndUpdate(
    { _id: id, patient: patientId, status: 'quoted', quoteExpiresAt: { $gt: now } },
    { $set: { status: 'confirmed', confirmedAt: now }, $push: { history: { status: 'confirmed', at: now, by: patientId } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    const current = await findForPatient(patientId, id);
    if (current.status === 'quoted') throw errors.conflict('This quote has expired. Ask the pharmacy for a new quote.', 'QUOTE_EXPIRED');
    throw stateError(current, 'confirmed');
  }
  await notifyPharmacy(updated.pharmacy, updated, { type: 'order.confirmed', title: 'Order confirmed', body: `The patient accepted the quote for order ${updated.referenceCode}.` });
  return getForPatient(patientId, id);
}

export async function cancelByPatient(patientId, id, { reason }) {
  const now = new Date();
  const updated = await PharmacyOrder.findOneAndUpdate(
    { _id: id, patient: patientId, status: { $in: OPEN_STATUSES }, dispensingStartedAt: null },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: reason }, $push: { history: { status: 'cancelled', at: now, by: patientId, note: reason } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw stateError(await findForPatient(patientId, id), 'cancelled');
  await notifyPharmacy(updated.pharmacy, updated, { type: 'order.cancelled', title: 'Order cancelled', body: `Order ${updated.referenceCode} was cancelled by the patient.` });
  return getForPatient(patientId, id);
}

// ----- Pharmacy (always scoped to the caller's organisation) -----

export async function listForPharmacy(orgId, { status, q, page = 1, limit = 20 }) {
  const filter = { pharmacy: orgId };
  if (status === 'open') filter.status = { $in: OPEN_STATUSES };
  else if (status) filter.status = status;
  if (q) filter.referenceCode = new RegExp(escapeRegex(q.trim().toUpperCase()));
  const { items, meta } = await paginate(PharmacyOrder, filter, { page, limit, sort: { createdAt: -1 } });
  const patients = await withPatients(items);
  return { items: items.map((o) => serializeOrder(o, { view: 'pharmacy', patient: patients.get(String(o.patient)) })), meta };
}

async function findForPharmacy(orgId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Order');
  const order = await PharmacyOrder.findOne({ _id: id, pharmacy: orgId }).lean();
  if (!order) throw errors.notFound('Order');
  return order;
}

/**
 * The order with the attached prescription. Also lists earlier dispensings of the same
 * prescription (any version) so the pharmacist can avoid supplying it twice — without naming
 * other pharmacies the patient used.
 */
export async function getForPharmacy(orgId, id) {
  const order = await findForPharmacy(orgId, id);
  const [pharmacy, patient, prescriptionDoc] = await Promise.all([
    Organization.findById(orgId).select('name contact address location').lean(),
    User.findById(order.patient).select('name').lean(),
    order.prescription ? Prescription.findById(order.prescription).lean() : null,
  ]);
  let otherDispensings = [];
  if (prescriptionDoc) {
    const versions = await Prescription.find({ chainId: prescriptionDoc.chainId }).select('_id').lean();
    const others = await PharmacyOrder.find({ _id: { $ne: order._id }, prescription: { $in: versions.map((v) => v._id) }, status: 'dispensed' })
      .select('referenceCode pharmacy dispensedAt lines')
      .sort({ dispensedAt: -1 })
      .lean();
    otherDispensings = others.map((o) => ({
      referenceCode: String(o.pharmacy) === String(orgId) ? o.referenceCode : null,
      atThisPharmacy: String(o.pharmacy) === String(orgId),
      dispensedAt: o.dispensedAt,
      lines: o.lines.map((l) => ({ name: l.name, quantity: l.quantity, unit: l.unit ?? null, prescriptionLine: l.prescriptionLine ?? null })),
    }));
  }
  return {
    order,
    data: serializeOrder(order, {
      view: 'pharmacy',
      pharmacy,
      patient,
      prescription: prescriptionDoc ? await hydratePrescriptions(prescriptionDoc) : null,
      otherDispensings,
    }),
  };
}

export async function quote(org, actorId, id, { lines, unavailable = [], deliveryFeeMinor = 0, note, validHours = 24 }) {
  const order = await findForPharmacy(org._id, id);
  if (!['requested', 'quoted'].includes(order.status)) throw stateError(order, 'quoted');
  const now = new Date();
  let prescription = null;
  if (order.prescription) {
    prescription = await Prescription.findById(order.prescription).lean();
    assertPrescriptionUsable(prescription, now);
  }
  const rxLine = (idx) => (prescription && idx != null ? prescription.items[idx] : undefined);

  const items = await inventory.itemsForQuote(org._id, lines.map((l) => l.inventoryItemId));
  const totals = new Map();
  const built = lines.map((l, idx) => {
    const path = `lines.${idx}.inventoryItemId`;
    const inv = items.get(l.inventoryItemId);
    if (!inv || !inv.active) throw errors.validation([{ path, message: 'Choose a product from your active inventory.' }]);
    if (inv.medicineStatus !== 'published') throw errors.validation([{ path, message: `${inv.medicineName} is no longer listed in the medicine database.` }]);
    if (inv.controlled) throw errors.validation([{ path, message: `${inv.medicineName} is a controlled medicine and cannot be supplied through online orders.` }]);
    if (l.prescriptionLine != null && !rxLine(l.prescriptionLine)) {
      throw errors.validation([{ path: `lines.${idx}.prescriptionLine`, message: 'That prescription line does not exist.' }]);
    }
    if (inv.requiresPrescription && !prescription) {
      throw errors.validation([{ path, message: `${inv.medicineName} needs a prescription, and this order has none attached.` }]);
    }
    if (inv.requiresPrescription && l.prescriptionLine == null) {
      throw errors.validation([{ path: `lines.${idx}.prescriptionLine`, message: `Select which prescribed medicine ${inv.medicineName} fulfils.` }]);
    }
    if (inv.priceMinor == null) throw errors.validation([{ path, message: `Set a price for ${inv.medicineName} in your inventory before quoting.` }]);
    if (inv.expiresOn && new Date(inv.expiresOn) <= expiryCutoff(now)) throw errors.validation([{ path, message: `The stock of ${inv.medicineName} on record has expired.` }]);
    const key = String(inv._id);
    totals.set(key, (totals.get(key) ?? 0) + l.quantity);
    if (totals.get(key) > inv.quantity) {
      throw errors.conflict(`Only ${inv.quantity} ${inv.unit}(s) of ${inv.medicineName} in stock.`, 'INSUFFICIENT_STOCK');
    }
    return {
      inventoryItem: inv._id,
      medicine: inv.medicine,
      name: inv.medicineName,
      brandName: inv.brandName,
      unit: inv.unit,
      quantity: l.quantity,
      unitPriceMinor: inv.priceMinor,
      lineTotalMinor: inv.priceMinor * l.quantity,
      requiresPrescription: Boolean(inv.requiresPrescription),
      prescriptionLine: l.prescriptionLine ?? undefined,
    };
  });
  const missing = unavailable.map((u, idx) => {
    if (u.prescriptionLine != null && !rxLine(u.prescriptionLine)) throw errors.validation([{ path: `unavailable.${idx}.prescriptionLine`, message: 'That prescription line does not exist.' }]);
    return { prescriptionLine: u.prescriptionLine, name: u.prescriptionLine != null ? rxLine(u.prescriptionLine).name : u.name, note: u.note };
  });
  const subtotalMinor = built.reduce((sum, l) => sum + l.lineTotalMinor, 0);
  const fee = order.fulfilment === 'delivery' ? deliveryFeeMinor : 0;

  const updated = await PharmacyOrder.findOneAndUpdate(
    { _id: order._id, pharmacy: org._id, status: { $in: ['requested', 'quoted'] } },
    {
      $set: {
        status: 'quoted',
        lines: built,
        unavailable: missing,
        subtotalMinor,
        deliveryFeeMinor: fee,
        totalMinor: subtotalMinor + fee,
        pharmacyNote: note,
        quotedAt: now,
        quotedBy: actorId,
        quoteExpiresAt: new Date(now.getTime() + validHours * HOUR_MS),
      },
      $push: { history: { status: 'quoted', at: now, by: actorId } },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw stateError(await findForPharmacy(org._id, id), 'quoted');
  await notifyPatient(updated, { type: order.status === 'quoted' ? 'order.requoted' : 'order.quoted', title: 'Your pharmacy order has a quote', body: `Order ${updated.referenceCode}: review the price and confirm.` });
  return updated;
}

const ADVANCE_FROM = { preparing: ['confirmed'], ready: ['confirmed', 'preparing'] };

export async function advance(org, actorId, id, { status, note }) {
  const now = new Date();
  const updated = await PharmacyOrder.findOneAndUpdate(
    { _id: id, pharmacy: org._id, status: { $in: ADVANCE_FROM[status] }, dispensingStartedAt: null },
    { $set: { status, [`${status}At`]: now }, $push: { history: { status, at: now, by: actorId, note } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw stateError(await findForPharmacy(org._id, id), `marked ${status}`);
  if (status === 'ready') {
    await notifyPatient(updated, {
      type: 'order.ready',
      title: updated.fulfilment === 'delivery' ? 'Your order is on its way' : 'Your order is ready to collect',
      body: `Order ${updated.referenceCode} is ready${updated.fulfilment === 'delivery' ? ' for delivery' : ' at the pharmacy'}.`,
    });
  }
  return updated;
}

/** Hands the medicines over: checks the prescription again, removes stock, records the pharmacist. */
export async function dispense(org, actorId, id, { amountPaidMinor, note }) {
  const now = new Date();
  const claimed = await PharmacyOrder.findOneAndUpdate(
    { _id: id, pharmacy: org._id, status: { $in: ['confirmed', 'preparing', 'ready'] }, dispensingStartedAt: null },
    { $set: { dispensingStartedAt: now } },
    { returnDocument: 'after' },
  ).lean();
  if (!claimed) throw stateError(await findForPharmacy(org._id, id), 'dispensed');
  try {
    if (claimed.prescription) assertPrescriptionUsable(await Prescription.findById(claimed.prescription).lean(), now);
    await inventory.deductForOrder(org._id, claimed, actorId);
  } catch (err) {
    await PharmacyOrder.updateOne({ _id: claimed._id }, { $unset: { dispensingStartedAt: 1 } });
    throw err;
  }
  const pharmacist = await User.findById(actorId).select('name').lean();
  const updated = await PharmacyOrder.findOneAndUpdate(
    { _id: claimed._id },
    {
      $set: { status: 'dispensed', dispensedAt: now, dispensedBy: actorId, dispensedByName: pharmacist?.name, amountPaidMinor: amountPaidMinor ?? claimed.totalMinor },
      $push: { history: { status: 'dispensed', at: now, by: actorId, note } },
    },
    { returnDocument: 'after' },
  ).lean();
  emitEvent(EVENTS.ORDER_DISPENSED, updated);
  await notifyPatient(updated, { type: 'order.dispensed', title: 'Order completed', body: `Order ${updated.referenceCode} has been handed over.` });
  return updated;
}

export async function reject(org, actorId, id, { reason }) {
  const now = new Date();
  const updated = await PharmacyOrder.findOneAndUpdate(
    { _id: id, pharmacy: org._id, status: { $in: OPEN_STATUSES }, dispensingStartedAt: null },
    { $set: { status: 'rejected', rejectedAt: now, rejectReason: reason }, $push: { history: { status: 'rejected', at: now, by: actorId, note: reason } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw stateError(await findForPharmacy(org._id, id), 'rejected');
  await notifyPatient(updated, { type: 'order.rejected', title: 'The pharmacy could not fulfil your order', body: `Order ${updated.referenceCode} was declined by the pharmacy.` });
  return updated;
}

// ----- Expiry -----

/** Quotes not confirmed in time, and requests never quoted, expire. */
export async function expireStaleOrders(now = new Date()) {
  const cutoff = new Date(now.getTime() - REQUEST_TIMEOUT_HOURS * HOUR_MS);
  const stale = await PharmacyOrder.find({
    $or: [
      { status: 'quoted', quoteExpiresAt: { $lte: now } },
      { status: 'requested', createdAt: { $lte: cutoff } },
    ],
  })
    .limit(200)
    .lean();
  for (const o of stale) {
    const updated = await PharmacyOrder.findOneAndUpdate(
      { _id: o._id, status: o.status },
      { $set: { status: 'expired', expiredAt: now }, $push: { history: { status: 'expired', at: now } } },
      { returnDocument: 'after' },
    ).lean();
    if (updated) {
      await notifyPatient(updated, {
        type: 'order.expired',
        title: 'Pharmacy order expired',
        body: o.status === 'quoted' ? `The quote for order ${o.referenceCode} was not confirmed in time.` : `Order ${o.referenceCode} did not receive a quote in time.`,
      }).catch((err) => logger.error({ err }, 'Failed to notify about an expired order'));
    }
  }
  return stale.length;
}

registerPeriodicTask('orders.expire', () => expireStaleOrders(), { everyMs: 10 * 60_000 });

// ----- Reports -----

export async function reportSummary(orgId, { from, to }) {
  const pharmacy = new mongoose.Types.ObjectId(String(orgId));
  const tz = env.DEFAULT_TIMEZONE;
  const [byStatus, dispensed, daily, top, stock] = await Promise.all([
    PharmacyOrder.aggregate([{ $match: { pharmacy, createdAt: { $gte: from, $lt: to } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    PharmacyOrder.aggregate([
      { $match: { pharmacy, status: 'dispensed', dispensedAt: { $gte: from, $lt: to } } },
      { $group: { _id: null, orders: { $sum: 1 }, revenueMinor: { $sum: { $ifNull: ['$amountPaidMinor', 0] } }, withPrescription: { $sum: { $cond: [{ $ifNull: ['$prescription', false] }, 1, 0] } } } },
    ]),
    PharmacyOrder.aggregate([
      { $match: { pharmacy, status: 'dispensed', dispensedAt: { $gte: from, $lt: to } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$dispensedAt', timezone: tz } }, orders: { $sum: 1 }, revenueMinor: { $sum: { $ifNull: ['$amountPaidMinor', 0] } } } },
      { $sort: { _id: 1 } },
    ]),
    StockMovement.aggregate([
      { $match: { organization: pharmacy, type: 'dispensed', createdAt: { $gte: from, $lt: to } } },
      { $group: { _id: '$item', units: { $sum: { $multiply: ['$change', -1] } } } },
      { $sort: { units: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'inventoryitems', localField: '_id', foreignField: '_id', as: 'item', pipeline: [{ $project: { medicineName: 1, brandName: 1, unit: 1 } }] } },
      { $set: { item: { $first: '$item' } } },
    ]),
    inventory.inventorySummary(orgId),
  ]);
  const d = dispensed[0] ?? { orders: 0, revenueMinor: 0, withPrescription: 0 };
  return {
    range: { from, to },
    ordersByStatus: Object.fromEntries(byStatus.map((s) => [s._id, s.count])),
    dispensed: { orders: d.orders, revenue: fromMinor(d.revenueMinor), withPrescription: d.withPrescription },
    daily: daily.map((r) => ({ date: r._id, orders: r.orders, revenue: fromMinor(r.revenueMinor) })),
    topProducts: top.map((t) => ({ itemId: String(t._id), name: t.item ? [t.item.medicineName, t.item.brandName && `(${t.item.brandName})`].filter(Boolean).join(' ') : 'Removed item', unit: t.item?.unit ?? null, units: t.units })),
    inventory: stock,
  };
}
