/**
 * Pharmacy inventory: staff management (always scoped to req.org), stock movements, public
 * availability, and stock deduction when an order is dispensed.
 */
import mongoose from 'mongoose';
import { InventoryItem, StockMovement } from './inventory.model.js';
import { Medicine, medicineDisplayName } from '../medicines/medicine.model.js';
import { PharmacyDetails } from '../organizations/pharmacyDetails.model.js';
import { EVENTS, onEvent } from '../../common/events.js';
import { errors } from '../../common/errors.js';
import { escapeRegex, paginate, paginationMeta } from '../../common/utils/pagination.js';
import { fromMinor } from '../../common/utils/money.js';
import { toLatLng } from '../../common/schemas.js';
import { ORG_TYPES, VERIFICATION_STATUS } from '../../common/permissions.js';
import { expiryCutoff } from '../../common/validation.js';

const DAY_MS = 86_400_000;
export const EXPIRY_WARNING_DAYS = 60;
export const STALE_AFTER_DAYS = 7;

// ----- Copies of pharmacy / medicine fields -----

export function pharmacySnapshot(org, details) {
  const snap = {
    name: org.name,
    verified: org.verificationStatus === VERIFICATION_STATUS.VERIFIED,
    province: org.address?.province,
    district: org.address?.district,
    municipality: org.address?.municipality,
    homeDelivery: Boolean(details?.homeDelivery),
    is24x7: Boolean(org.is24x7),
    licenseExpiresOn: details?.licenseExpiresOn,
  };
  if (org.location?.coordinates?.length === 2) snap.location = { type: 'Point', coordinates: org.location.coordinates };
  return snap;
}

function medicineSnapshot(m) {
  return { medicineName: medicineDisplayName(m), medicineStatus: m.status, requiresPrescription: Boolean(m.requiresPrescription), controlled: Boolean(m.controlled) };
}

onEvent(EVENTS.ORGANIZATION_UPDATED, async (org) => {
  if (org?.type !== ORG_TYPES.PHARMACY) return;
  const details = await PharmacyDetails.findOne({ organization: org._id }).lean();
  await InventoryItem.updateMany({ organization: org._id }, { $set: { pharmacy: pharmacySnapshot(org, details) } });
});

onEvent(EVENTS.MEDICINE_UPDATED, async (medicine) => {
  await InventoryItem.updateMany({ medicine: medicine._id }, { $set: medicineSnapshot(medicine) });
});

// ----- Serialisation -----

export function stockLevel(item, now = new Date()) {
  if (!item.active) return 'inactive';
  if (item.expiresOn && new Date(item.expiresOn) <= expiryCutoff(now)) return 'expired';
  if (item.quantity <= 0) return 'out_of_stock';
  if (item.quantity <= (item.lowStockThreshold ?? 0)) return 'low';
  return 'in_stock';
}

function lastUpdated(i) {
  const times = [i.lastStockUpdateAt, i.priceUpdatedAt].filter(Boolean).map((d) => new Date(d).getTime());
  return times.length ? new Date(Math.max(...times)) : i.updatedAt;
}

/** Staff view: exact quantities, batch and expiry. */
export function serializeItem(i, now = new Date()) {
  const expiresOn = i.expiresOn ?? null;
  const msToExpiry = expiresOn ? new Date(expiresOn).getTime() - expiryCutoff(now).getTime() : null;
  return {
    id: String(i._id),
    medicineId: String(i.medicine),
    medicineName: i.medicineName,
    brandName: i.brandName ?? null,
    unit: i.unit,
    packSize: i.packSize ?? null,
    price: fromMinor(i.priceMinor),
    quantity: i.quantity,
    lowStockThreshold: i.lowStockThreshold,
    batchNumber: i.batchNumber ?? null,
    expiresOn,
    expiringSoon: msToExpiry != null && msToExpiry > 0 && msToExpiry <= EXPIRY_WARNING_DAYS * DAY_MS,
    active: i.active,
    stockLevel: stockLevel(i, now),
    requiresPrescription: Boolean(i.requiresPrescription),
    controlled: Boolean(i.controlled),
    medicineStatus: i.medicineStatus,
    lastStockUpdateAt: i.lastStockUpdateAt ?? null,
    priceUpdatedAt: i.priceUpdatedAt ?? null,
    updatedAt: i.updatedAt,
    isDemoData: Boolean(i.isSeedData),
  };
}

/** Public view: no exact quantities, always with the time of the pharmacy's last update. */
export function serializeAvailability(i, now = new Date()) {
  const updated = lastUpdated(i);
  return {
    itemId: String(i._id),
    medicineId: String(i.medicine),
    medicineName: i.medicineName,
    brandName: i.brandName ?? null,
    unit: i.unit,
    packSize: i.packSize ?? null,
    price: fromMinor(i.priceMinor),
    // When the pharmacy last set this price (patients see it next to the price).
    priceUpdatedAt: i.priceMinor != null ? (i.priceUpdatedAt ?? null) : null,
    stockLevel: stockLevel(i, now) === 'low' ? 'low' : 'in_stock',
    lastUpdatedAt: updated,
    stale: Boolean(updated && now.getTime() - new Date(updated).getTime() > STALE_AFTER_DAYS * DAY_MS),
    requiresPrescription: Boolean(i.requiresPrescription),
    controlled: Boolean(i.controlled),
    pharmacy: {
      id: String(i.organization),
      name: i.pharmacy?.name ?? null,
      district: i.pharmacy?.district ?? null,
      municipality: i.pharmacy?.municipality ?? null,
      location: toLatLng(i.pharmacy?.location),
      homeDelivery: Boolean(i.pharmacy?.homeDelivery),
      is24x7: Boolean(i.pharmacy?.is24x7),
    },
    ...(i.distanceMeters != null ? { distanceMeters: Math.round(i.distanceMeters) } : {}),
    isDemoData: Boolean(i.isSeedData),
  };
}

// ----- Public availability -----

/** Items the public may see: active, in stock, not expired, at a verified pharmacy with a current licence. */
export function publicAvailabilityFilter(now = new Date()) {
  const cutoff = expiryCutoff(now);
  return {
    active: true,
    medicineStatus: 'published',
    'pharmacy.verified': true,
    quantity: { $gt: 0 },
    $and: [
      { $or: [{ expiresOn: null }, { expiresOn: { $gt: cutoff } }] },
      { $or: [{ 'pharmacy.licenseExpiresOn': null }, { 'pharmacy.licenseExpiresOn': { $gt: cutoff } }] },
    ],
  };
}

const PRICED_FIRST = [
  { $set: { _hasPrice: { $cond: [{ $in: [{ $type: '$priceMinor' }, ['missing', 'null']] }, 0, 1] } } },
  { $sort: { _hasPrice: -1, priceMinor: 1, lastStockUpdateAt: -1 } },
];

/**
 * Where a medicine is reported in stock. Nearest first when a location is given, otherwise
 * cheapest first (items without a price last).
 */
export async function availabilityForMedicine(medicineId, { lat, lng, radiusKm = 25, district, limit = 30 }) {
  const now = new Date();
  const filter = { medicine: new mongoose.Types.ObjectId(String(medicineId)), ...publicAvailabilityFilter(now) };
  if (district) filter['pharmacy.district'] = district;
  const near = lat != null && lng != null;
  const rows = await InventoryItem.aggregate(
    near
      ? [
          { $geoNear: { near: { type: 'Point', coordinates: [lng, lat] }, key: 'pharmacy.location', distanceField: 'distanceMeters', maxDistance: radiusKm * 1000, query: filter, spherical: true } },
          { $limit: limit },
        ]
      : [{ $match: filter }, ...PRICED_FIRST, { $limit: limit }],
  );
  const items = rows.map((r) => serializeAvailability(r, now));
  const prices = items.map((i) => i.price).filter((p) => p != null);
  return {
    items,
    summary: {
      pharmacies: new Set(items.map((i) => i.pharmacy.id)).size,
      lowestPrice: prices.length ? Math.min(...prices) : null,
      highestPrice: prices.length ? Math.max(...prices) : null,
      sortedBy: near ? 'distance' : 'price',
    },
  };
}

/** What one verified pharmacy reports in stock (public). */
export async function publicStockForPharmacy(orgId, { q, otcOnly, item, page = 1, limit = 20 }) {
  const now = new Date();
  const filter = { organization: new mongoose.Types.ObjectId(String(orgId)), ...publicAvailabilityFilter(now) };
  if (otcOnly) filter.requiresPrescription = false;
  if (item) filter._id = new mongoose.Types.ObjectId(String(item));
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$and.push({ $or: [{ medicineName: re }, { brandName: re }] });
  }
  const [result] = await InventoryItem.aggregate([
    { $match: filter },
    { $facet: { items: [{ $sort: { medicineName: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit }], total: [{ $count: 'count' }] } },
  ]);
  return { items: result.items.map((r) => serializeAvailability(r, now)), meta: paginationMeta({ page, limit }, result.total[0]?.count ?? 0) };
}

// ----- Staff management (scoped to the caller's organisation) -----

export async function listForOrganization(orgId, { q, filter = 'active', page = 1, limit = 20 }) {
  const now = new Date();
  const f = { organization: orgId };
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    f.$or = [{ medicineName: re }, { brandName: re }, { batchNumber: re }];
  }
  switch (filter) {
    case 'low':
      Object.assign(f, { active: true, $expr: { $and: [{ $gt: ['$quantity', 0] }, { $lte: ['$quantity', '$lowStockThreshold'] }] } });
      break;
    case 'out':
      Object.assign(f, { active: true, quantity: { $lte: 0 } });
      break;
    case 'expiring':
      Object.assign(f, { active: true, expiresOn: { $gt: expiryCutoff(now), $lte: new Date(expiryCutoff(now).getTime() + EXPIRY_WARNING_DAYS * DAY_MS) } });
      break;
    case 'expired':
      Object.assign(f, { expiresOn: { $lte: expiryCutoff(now) }, quantity: { $gt: 0 } });
      break;
    case 'inactive':
      f.active = false;
      break;
    case 'all':
      break;
    default:
      f.active = true;
  }
  const { items, meta } = await paginate(InventoryItem, f, { page, limit, sort: { medicineName: 1, brandKey: 1 } });
  return { items: items.map((i) => serializeItem(i, now)), meta };
}

export async function inventorySummary(orgId) {
  const cutoff = expiryCutoff();
  const soon = new Date(cutoff.getTime() + EXPIRY_WARNING_DAYS * DAY_MS);
  const [r] = await InventoryItem.aggregate([
    { $match: { organization: new mongoose.Types.ObjectId(String(orgId)) } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        active: { $sum: { $cond: ['$active', 1, 0] } },
        outOfStock: { $sum: { $cond: [{ $and: ['$active', { $lte: ['$quantity', 0] }] }, 1, 0] } },
        low: { $sum: { $cond: [{ $and: ['$active', { $gt: ['$quantity', 0] }, { $lte: ['$quantity', '$lowStockThreshold'] }] }, 1, 0] } },
        // Expired units still on hand (shown for sale or not): they need to be written off.
        expired: { $sum: { $cond: [{ $and: [{ $ne: [{ $ifNull: ['$expiresOn', null] }, null] }, { $lte: ['$expiresOn', cutoff] }, { $gt: ['$quantity', 0] }] }, 1, 0] } },
        expiringSoon: { $sum: { $cond: [{ $and: ['$active', { $gt: ['$expiresOn', cutoff] }, { $lte: ['$expiresOn', soon] }] }, 1, 0] } },
        unpriced: { $sum: { $cond: [{ $and: ['$active', { $in: [{ $type: '$priceMinor' }, ['missing', 'null']] }] }, 1, 0] } },
      },
    },
  ]);
  const { _id, ...counts } = r ?? { _id: null, total: 0, active: 0, outOfStock: 0, low: 0, expired: 0, expiringSoon: 0, unpriced: 0 };
  return counts;
}

async function findOwnItem(orgId, itemId) {
  if (!mongoose.isValidObjectId(itemId)) throw errors.notFound('Inventory item');
  const item = await InventoryItem.findOne({ _id: itemId, organization: orgId });
  if (!item) throw errors.notFound('Inventory item');
  return item;
}

function duplicateItem() {
  return errors.conflict('This product (same medicine, brand and unit) is already in your inventory. Update its stock instead.', 'INVENTORY_ITEM_EXISTS');
}

export async function createItem(org, actorId, input) {
  const medicine = await Medicine.findOne({ _id: input.medicineId, status: 'published' }).lean();
  if (!medicine) throw errors.validation([{ path: 'medicineId', message: 'Choose a medicine from the database.' }]);
  const details = await PharmacyDetails.findOne({ organization: org._id }).lean();
  const now = new Date();
  let item;
  try {
    item = await InventoryItem.create({
      organization: org._id,
      medicine: medicine._id,
      brandName: input.brandName,
      unit: input.unit,
      packSize: input.packSize,
      priceMinor: input.priceMinor ?? undefined,
      quantity: input.quantity,
      lowStockThreshold: input.lowStockThreshold,
      batchNumber: input.batchNumber,
      expiresOn: input.expiresOn,
      lastStockUpdateAt: now,
      priceUpdatedAt: input.priceMinor != null ? now : undefined,
      updatedBy: actorId,
      ...medicineSnapshot(medicine),
      pharmacy: pharmacySnapshot(org, details),
    });
  } catch (err) {
    if (err?.code === 11000) throw duplicateItem();
    throw err;
  }
  if (item.quantity > 0) {
    await StockMovement.create({ organization: org._id, item: item._id, medicine: medicine._id, type: 'initial', change: item.quantity, quantityAfter: item.quantity, batchNumber: item.batchNumber, actor: actorId, reason: 'Opening stock' });
  }
  return serializeItem(item.toObject());
}

export async function updateItem(org, actorId, itemId, changes) {
  const item = await findOwnItem(org._id, itemId);
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'priceMinor') {
      // Only a real price change counts as a price update shown to the public.
      if ((value ?? null) !== (item.priceMinor ?? null)) item.priceUpdatedAt = new Date();
      item.set('priceMinor', value ?? undefined);
    } else {
      item.set(key, value);
    }
  }
  item.updatedBy = actorId;
  try {
    await item.save();
  } catch (err) {
    if (err?.code === 11000) throw duplicateItem();
    throw err;
  }
  return serializeItem(item.toObject());
}

/**
 * Records a stock change. Removals are conditional on enough stock being present, so two
 * simultaneous removals can never take the quantity below zero.
 */
export async function adjustStock(org, actorId, itemId, { type, change, reason, batchNumber, expiresOn }) {
  const item = await findOwnItem(org._id, itemId);
  const now = new Date();
  const set = { lastStockUpdateAt: now, updatedBy: actorId };
  if (type === 'restock') {
    const currentExpiry = item.expiresOn ? new Date(item.expiresOn) : null;
    // A new batch's date must never make expired units on the shelf look sellable again.
    if (currentExpiry && currentExpiry <= expiryCutoff(now) && item.quantity > 0) {
      throw errors.conflict(
        `${item.quantity} ${item.unit}(s) on hand expired on ${currentExpiry.toISOString().slice(0, 10)}. Record them as expired (removed from sale) before adding a new batch.`,
        'EXPIRED_STOCK_ON_HAND',
      );
    }
    if (batchNumber) set.batchNumber = batchNumber;
    // Keep the *earliest* expiry of stock on hand: a later batch does not hide an earlier expiry.
    if (expiresOn && (item.quantity <= 0 || !currentExpiry || currentExpiry <= expiryCutoff(now) || expiresOn < currentExpiry)) set.expiresOn = expiresOn;
  }
  const filter = { _id: item._id, organization: org._id };
  if (change < 0) filter.quantity = { $gte: -change };
  const updated = await InventoryItem.findOneAndUpdate(filter, { $inc: { quantity: change }, $set: set }, { returnDocument: 'after' }).lean();
  if (!updated) throw errors.conflict(`Only ${item.quantity} ${item.unit}(s) in stock — you cannot remove ${-change}.`, 'INSUFFICIENT_STOCK');
  await StockMovement.create({ organization: org._id, item: updated._id, medicine: updated.medicine, type, change, quantityAfter: updated.quantity, reason, batchNumber, actor: actorId });
  return serializeItem(updated);
}

export async function listMovements(orgId, itemId, { page = 1, limit = 20 }) {
  await findOwnItem(orgId, itemId);
  const { items, meta } = await paginate(StockMovement, { organization: orgId, item: itemId }, { page, limit, sort: { createdAt: -1 }, populate: { path: 'actor', select: 'name' } });
  return {
    items: items.map((m) => ({
      id: String(m._id),
      type: m.type,
      change: m.change,
      quantityAfter: m.quantityAfter,
      reason: m.reason ?? null,
      batchNumber: m.batchNumber ?? null,
      orderId: m.order ? String(m.order) : null,
      actor: m.actor ? { id: String(m.actor._id), name: m.actor.name } : null,
      createdAt: m.createdAt,
    })),
    meta,
  };
}

// ----- Used by orders -----

/** Inventory items of one pharmacy by id (for quoting). */
export async function itemsForQuote(orgId, itemIds) {
  const items = await InventoryItem.find({ _id: { $in: itemIds }, organization: orgId }).lean();
  return new Map(items.map((i) => [String(i._id), i]));
}

/**
 * Removes the stock for every line of an order, all or nothing: if one line cannot be removed
 * (not enough stock, or the stock on hand has expired), lines already removed are put back.
 */
export async function deductForOrder(orgId, order, actorId) {
  const now = new Date();
  const done = [];
  for (const line of order.lines) {
    const updated = await InventoryItem.findOneAndUpdate(
      { _id: line.inventoryItem, organization: orgId, quantity: { $gte: line.quantity }, $or: [{ expiresOn: null }, { expiresOn: { $gt: expiryCutoff(now) } }] },
      { $inc: { quantity: -line.quantity }, $set: { lastStockUpdateAt: now } },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) {
      for (const d of done) await InventoryItem.updateOne({ _id: d.item }, { $inc: { quantity: d.quantity } });
      const current = await InventoryItem.findById(line.inventoryItem).select('quantity expiresOn').lean();
      if (current?.expiresOn && current.expiresOn <= expiryCutoff(now)) {
        throw errors.conflict(`The stock of ${line.name} on record has expired. Expired medicine must not be dispensed — update the batch first.`, 'STOCK_EXPIRED');
      }
      throw errors.conflict(`Not enough stock of ${line.name} to dispense this order (${current?.quantity ?? 0} left).`, 'INSUFFICIENT_STOCK');
    }
    done.push({ item: updated._id, medicine: updated.medicine, quantity: line.quantity, after: updated.quantity, batchNumber: updated.batchNumber });
  }
  await StockMovement.insertMany(
    done.map((d) => ({ organization: orgId, item: d.item, medicine: d.medicine, type: 'dispensed', change: -d.quantity, quantityAfter: d.after, batchNumber: d.batchNumber, order: order._id, actor: actorId, reason: `Order ${order.referenceCode}` })),
  );
}
