/**
 * Healthcare expenses and budgets. Every query is scoped to the signed-in patient.
 *
 * Expenses are amounts the patient spent (or, for a dispensed pharmacy order, the amount the
 * pharmacy recorded at hand-over, which the patient can correct). Nothing here is a price
 * estimate or a bill.
 */
import mongoose from 'mongoose';
import { DateTime } from 'luxon';
import { CATEGORY_GROUPS, CATEGORY_KEYS, CURRENCY, EXPENSE_CATEGORIES, Expense, ExpenseBudget } from './expense.model.js';
import { Appointment } from '../appointments/appointment.model.js';
import { Prescription } from '../prescriptions/prescription.model.js';
import { PharmacyOrder } from '../orders/pharmacyOrder.model.js';
import { Medicine, medicineDisplayName } from '../medicines/medicine.model.js';
import { deleteStoredFile, serializeFile, storeUpload } from '../files/files.service.js';
import { notify } from '../notifications/notifications.service.js';
import { errors } from '../../common/errors.js';
import { fromMinor } from '../../common/utils/money.js';
import { escapeRegex, paginationMeta } from '../../common/utils/pagination.js';
import { env } from '../../config/env.js';

const oid = (id) => new mongoose.Types.ObjectId(String(id));
/** A calendar date as stored: midnight UTC of that day. */
const utcDay = (isoDay) => new Date(`${isoDay}T00:00:00.000Z`);
const nowInNepal = () => DateTime.now().setZone(env.DEFAULT_TIMEZONE);
/** The calendar day in Nepal on which an instant fell. */
const nepalDayOf = (instant) => utcDay(DateTime.fromJSDate(new Date(instant)).setZone(env.DEFAULT_TIMEZONE).toISODate());

const POPULATE = [
  { path: 'appointment', select: 'referenceCode startAt practitioner', populate: { path: 'practitioner', select: 'name' } },
  { path: 'prescription', select: 'referenceCode issuedAt version' },
  { path: 'pharmacyOrder', select: 'referenceCode dispensedAt pharmacy', populate: { path: 'pharmacy', select: 'name' } },
  { path: 'medicine', select: 'genericName strength form' },
  { path: 'receipt', match: { deletedAt: null } },
];

export function serializeExpense(e) {
  return {
    id: String(e._id),
    category: e.category,
    categoryLabel: EXPENSE_CATEGORIES[e.category],
    amount: fromMinor(e.amountMinor),
    currency: e.currency ?? CURRENCY,
    date: e.date.toISOString().slice(0, 10),
    description: e.description ?? null,
    providerName: e.providerName ?? null,
    appointment: e.appointment?._id
      ? { id: String(e.appointment._id), referenceCode: e.appointment.referenceCode, startAt: e.appointment.startAt, doctorName: e.appointment.practitioner?.name ?? null }
      : null,
    prescription: e.prescription?._id ? { id: String(e.prescription._id), referenceCode: e.prescription.referenceCode, issuedAt: e.prescription.issuedAt } : null,
    pharmacyOrder: e.pharmacyOrder?._id
      ? { id: String(e.pharmacyOrder._id), referenceCode: e.pharmacyOrder.referenceCode, pharmacyName: e.pharmacyOrder.pharmacy?.name ?? null, dispensedAt: e.pharmacyOrder.dispensedAt ?? null }
      : null,
    medicine: e.medicine?._id ? { id: String(e.medicine._id), name: medicineDisplayName(e.medicine) } : null,
    receipt: e.receipt?._id ? serializeFile(e.receipt) : null,
    source: e.source ?? 'manual',
    pharmacyRecordedAmount: fromMinor(e.pharmacyRecordedAmountMinor),
    isDemoData: Boolean(e.isSeedData),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

async function loadOwn(patientId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Expense');
  const e = await Expense.findOne({ _id: id, patient: patientId });
  if (!e) throw errors.notFound('Expense');
  return e;
}

export async function getExpense(patientId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Expense');
  const e = await Expense.findOne({ _id: id, patient: patientId }).populate(POPULATE).lean();
  if (!e) throw errors.notFound('Expense');
  return serializeExpense(e);
}

/** Checks each link points at the patient's own record (or a published medicine). */
async function resolveLinks(patientId, input) {
  const issues = [];
  const out = {};
  const check = async (key, field, exists, message) => {
    if (input[key] === undefined || input[key] === null) {
      out[field] = undefined;
      return;
    }
    if (await exists(input[key])) out[field] = input[key];
    else issues.push({ path: key, message });
  };
  await Promise.all([
    check('appointmentId', 'appointment', (id) => Appointment.exists({ _id: id, patient: patientId }), 'Choose one of your own appointments'),
    check('prescriptionId', 'prescription', (id) => Prescription.exists({ _id: id, patient: patientId }), 'Choose one of your own prescriptions'),
    check('medicineId', 'medicine', (id) => Medicine.exists({ _id: id, status: 'published' }), 'Choose a medicine from the database'),
  ]);
  if (issues.length) throw errors.validation(issues);
  return out;
}

export async function createExpense(patientId, input) {
  const doc = { patient: patientId, source: 'manual', category: input.category, amountMinor: input.amount, date: input.date, description: input.description, providerName: input.providerName };
  const links = await resolveLinks(patientId, input);

  if (input.pharmacyOrderId) {
    const order = await PharmacyOrder.findOne({ _id: input.pharmacyOrderId, patient: patientId }).populate('pharmacy', 'name').lean();
    if (!order) throw errors.validation([{ path: 'pharmacyOrderId', message: 'Choose one of your own pharmacy orders' }]);
    if (order.status !== 'dispensed') throw errors.invalidState('You can add an order to your expenses once the pharmacy has handed it over.');
    const recorded = order.amountPaidMinor ?? order.totalMinor ?? null;
    Object.assign(doc, {
      source: 'pharmacy_order',
      pharmacyOrder: order._id,
      pharmacyRecordedAmountMinor: recorded ?? undefined,
      category: input.category ?? 'medicines',
      amountMinor: input.amount ?? recorded,
      date: input.date ?? nepalDayOf(order.dispensedAt),
      providerName: input.providerName ?? order.pharmacy?.name,
    });
    if (input.prescriptionId === undefined && order.prescription) links.prescription = order.prescription;
    if (!doc.amountMinor) throw errors.validation([{ path: 'amount', message: 'The pharmacy did not record an amount for this order. Enter what you paid.' }]);
  }

  let created;
  try {
    created = await Expense.create({ ...doc, ...links });
  } catch (err) {
    if (err?.code === 11000) throw errors.conflict('This order is already in your expenses.', 'EXPENSE_EXISTS_FOR_ORDER');
    throw err;
  }
  await alertOnBudgets(patientId, created);
  return getExpense(patientId, created._id);
}

export async function updateExpense(patientId, id, input) {
  const e = await loadOwn(patientId, id);
  const links = await resolveLinks(patientId, input);
  e.category = input.category;
  e.amountMinor = input.amount;
  e.date = input.date;
  e.description = input.description;
  e.providerName = input.providerName;
  e.appointment = links.appointment;
  e.prescription = links.prescription;
  e.medicine = links.medicine;
  await e.save();
  await alertOnBudgets(patientId, e);
  return getExpense(patientId, e._id);
}

export async function deleteExpense(patientId, id) {
  const e = await loadOwn(patientId, id);
  await e.deleteOne();
  if (e.receipt) await deleteStoredFile(e.receipt, { owner: patientId });
}

export async function attachReceipt(patientId, id, file) {
  const e = await loadOwn(patientId, id);
  const stored = await storeUpload(file, { owner: patientId, purpose: 'expense_receipt' });
  const previous = e.receipt;
  e.receipt = stored._id;
  await e.save();
  if (previous) await deleteStoredFile(previous, { owner: patientId });
  return getExpense(patientId, e._id);
}

export async function removeReceipt(patientId, id) {
  const e = await loadOwn(patientId, id);
  const previous = e.receipt;
  e.receipt = undefined;
  await e.save();
  if (previous) await deleteStoredFile(previous, { owner: patientId });
  return getExpense(patientId, e._id);
}

function listFilter(patientId, { from, to, category, q, pharmacyOrder }) {
  const filter = { patient: oid(patientId) };
  if (from || to) filter.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (category) filter.category = category;
  if (pharmacyOrder) filter.pharmacyOrder = oid(pharmacyOrder);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ description: re }, { providerName: re }];
  }
  return filter;
}

export async function listExpenses(patientId, { page = 1, limit = 20, ...query }) {
  const filter = listFilter(patientId, query);
  const [items, total, [sum]] = await Promise.all([
    Expense.find(filter).sort({ date: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate(POPULATE).lean(),
    Expense.countDocuments(filter),
    Expense.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: '$amountMinor' } } }]),
  ]);
  return { items: items.map(serializeExpense), meta: { ...paginationMeta({ page, limit }, total), totalAmount: fromMinor(sum?.total ?? 0), currency: CURRENCY } };
}

/** Every expense matching the filter, oldest first, for export. */
export async function expensesForExport(patientId, query) {
  const items = await Expense.find(listFilter(patientId, query)).sort({ date: 1, createdAt: 1 }).populate(POPULATE).lean();
  return items.map(serializeExpense);
}

// ----- Budgets -----

function currentPeriods() {
  const today = nowInNepal();
  const month = today.startOf('month');
  const year = today.startOf('year');
  return {
    monthly: { key: month.toFormat('yyyy-MM'), label: month.toFormat('LLLL yyyy'), from: utcDay(month.toISODate()), to: utcDay(month.plus({ months: 1 }).toISODate()) },
    yearly: { key: String(year.year), label: String(year.year), from: utcDay(year.toISODate()), to: utcDay(year.plus({ years: 1 }).toISODate()) },
  };
}

async function spentByCategory(patientId, { from, to }) {
  const rows = await Expense.aggregate([
    { $match: { patient: oid(patientId), date: { $gte: from, $lt: to } } },
    { $group: { _id: '$category', total: { $sum: '$amountMinor' } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.total]));
}

/** Each budget with what has been spent in its current period (Nepal calendar). */
export async function budgetStatus(patientId) {
  const budgets = await ExpenseBudget.find({ patient: patientId }).lean();
  if (!budgets.length) return [];
  const periods = currentPeriods();
  const [monthly, yearly] = await Promise.all([spentByCategory(patientId, periods.monthly), spentByCategory(patientId, periods.yearly)]);
  const spentIn = { monthly, yearly };
  const order = (b) => (b.category ? CATEGORY_KEYS.indexOf(b.category) + 1 : 0);
  return budgets
    .sort((a, b) => a.period.localeCompare(b.period) || order(a) - order(b))
    .map((b) => {
      const byCategory = spentIn[b.period];
      const spentMinor = b.category ? (byCategory.get(b.category) ?? 0) : [...byCategory.values()].reduce((s, v) => s + v, 0);
      const ratio = spentMinor / b.limitMinor;
      return {
        id: String(b._id),
        category: b.category ?? null,
        categoryLabel: b.category ? EXPENSE_CATEGORIES[b.category] : 'All healthcare spending',
        period: b.period,
        periodKey: periods[b.period].key,
        periodLabel: periods[b.period].label,
        limit: fromMinor(b.limitMinor),
        spent: fromMinor(spentMinor),
        remaining: fromMinor(Math.max(0, b.limitMinor - spentMinor)),
        percent: Math.round(ratio * 100),
        status: ratio > 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok',
      };
    });
}

export async function replaceBudgets(patientId, budgets) {
  await ExpenseBudget.deleteMany({ patient: patientId });
  if (budgets.length) await ExpenseBudget.insertMany(budgets.map((b) => ({ patient: patientId, category: b.category, period: b.period, limitMinor: b.limit })));
  return budgetStatus(patientId);
}

/**
 * After an expense is saved: if it falls in a current budget period and that budget is now
 * exceeded, send one in-app notification per budget and period. The text names no amounts or
 * categories, which can reveal health information on a shared screen.
 */
async function alertOnBudgets(patientId, expense) {
  const statuses = await budgetStatus(patientId);
  const periods = currentPeriods();
  for (const b of statuses) {
    const p = periods[b.period];
    const inPeriod = expense.date >= p.from && expense.date < p.to;
    const counts = !b.category || b.category === expense.category;
    if (b.status !== 'over' || !inPeriod || !counts) continue;
    await notify(patientId, {
      category: 'expense',
      type: 'expense.budget_over',
      title: 'A healthcare budget has been passed',
      body: 'Your spending has gone over one of the budgets you set. Open your expenses to see the details.',
      link: '/patient/expenses',
      sensitive: true,
      channels: [],
      dedupeKey: `budget-over:${b.id}:${b.periodKey}`,
    });
  }
}

// ----- Reports -----

export async function report(patientId, { year } = {}) {
  const today = nowInNepal();
  const selectedYear = year ?? today.year;
  const pid = oid(patientId);
  const inYear = { patient: pid, date: { $gte: utcDay(`${selectedYear}-01-01`), $lt: utcDay(`${selectedYear + 1}-01-01`) } };
  const periods = currentPeriods();
  const sumIn = async (match) => (await Expense.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: '$amountMinor' }, count: { $sum: 1 } } }]))[0] ?? { total: 0, count: 0 };

  const [monthlyRows, categoryRows, yearRows, allTime, thisMonth, thisYear, budgets] = await Promise.all([
    Expense.aggregate([{ $match: inYear }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, total: { $sum: '$amountMinor' }, count: { $sum: 1 } } }]),
    Expense.aggregate([{ $match: inYear }, { $group: { _id: '$category', total: { $sum: '$amountMinor' }, count: { $sum: 1 } } }]),
    Expense.aggregate([{ $match: { patient: pid } }, { $group: { _id: { $year: '$date' }, total: { $sum: '$amountMinor' }, count: { $sum: 1 } } }, { $sort: { _id: -1 } }]),
    sumIn({ patient: pid }),
    sumIn({ patient: pid, date: { $gte: periods.monthly.from, $lt: periods.monthly.to } }),
    sumIn({ patient: pid, date: { $gte: periods.yearly.from, $lt: periods.yearly.to } }),
    budgetStatus(patientId),
  ]);

  const byMonth = new Map(monthlyRows.map((r) => [r._id, r]));
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const key = `${selectedYear}-${String(i + 1).padStart(2, '0')}`;
    return { month: key, total: fromMinor(byMonth.get(key)?.total ?? 0), count: byMonth.get(key)?.count ?? 0 };
  });
  const byCat = new Map(categoryRows.map((r) => [r._id, r]));
  const byCategory = CATEGORY_KEYS.map((k) => ({ category: k, label: EXPENSE_CATEGORIES[k], total: fromMinor(byCat.get(k)?.total ?? 0), count: byCat.get(k)?.count ?? 0 })).sort((a, b) => b.total - a.total);
  const yearTotalMinor = categoryRows.reduce((s, r) => s + r.total, 0);
  const groups = Object.fromEntries(Object.entries(CATEGORY_GROUPS).map(([g, cats]) => [g, fromMinor(cats.reduce((s, c) => s + (byCat.get(c)?.total ?? 0), 0))]));
  const monthsElapsed = selectedYear < today.year ? 12 : selectedYear === today.year ? today.month : 0;

  return {
    currency: CURRENCY,
    year: selectedYear,
    today: today.toISODate(),
    totals: {
      allTime: fromMinor(allTime.total),
      allTimeCount: allTime.count,
      year: fromMinor(yearTotalMinor),
      yearCount: categoryRows.reduce((s, r) => s + r.count, 0),
      monthlyAverage: monthsElapsed ? fromMinor(Math.round(yearTotalMinor / monthsElapsed)) : null,
      thisMonth: fromMinor(thisMonth.total),
      thisMonthLabel: periods.monthly.label,
      thisYear: fromMinor(thisYear.total),
    },
    monthly,
    byCategory,
    groups,
    years: yearRows.map((r) => ({ year: r._id, total: fromMinor(r.total), count: r.count })),
    budgets,
  };
}
