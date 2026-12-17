/**
 * CSV and PDF exports of a patient's own expenses.
 */
import PDFDocument from 'pdfkit';
import { DateTime } from 'luxon';
import { env } from '../../config/env.js';
import { EXPENSE_CATEGORIES } from './expense.model.js';

const SOURCE_TEXT = {
  manual: 'Entered by you',
  pharmacy_order: 'Recorded by the pharmacy at hand-over',
};

function sourceText(e) {
  if (e.source === 'pharmacy_order' && e.pharmacyRecordedAmount != null && e.pharmacyRecordedAmount !== e.amount) {
    return `${SOURCE_TEXT.pharmacy_order} (Rs ${e.pharmacyRecordedAmount.toFixed(2)}), changed by you`;
  }
  return SOURCE_TEXT[e.source] ?? SOURCE_TEXT.manual;
}

function linksText(e) {
  return [
    e.appointment && `Appointment ${e.appointment.referenceCode}`,
    e.prescription && `Prescription ${e.prescription.referenceCode}`,
    e.pharmacyOrder && `Pharmacy order ${e.pharmacyOrder.referenceCode}`,
    e.medicine && `Medicine: ${e.medicine.name}`,
  ]
    .filter(Boolean)
    .join('; ');
}

// A cell starting with one of these can run as a formula when the file is opened in a spreadsheet.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value) {
  if (value == null) return '';
  let s = String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replaceAll('"', '""')}"`;
  return s;
}

/** RFC 4180 CSV with a byte-order mark so spreadsheet programs read Nepali text as UTF-8. */
export function expensesCsv(expenses) {
  const header = ['Date', 'Category', 'Amount (NPR)', 'Description', 'Provider', 'Linked records', 'Source of amount', 'Receipt attached'];
  const rows = expenses.map((e) => [
    csvCell(e.date),
    csvCell(EXPENSE_CATEGORIES[e.category]),
    e.amount.toFixed(2),
    csvCell(e.description),
    csvCell(e.providerName),
    csvCell(linksText(e)),
    csvCell(sourceText(e)),
    e.receipt ? 'Yes' : 'No',
  ]);
  return `\uFEFF${[header.map(csvCell), ...rows].map((r) => r.join(',')).join('\r\n')}\r\n`;
}

// The built-in PDF fonts cover Latin text only; other scripts would print as garbage.
const NON_LATIN = /[^\x20-\x7E\xA0-\xFF\n]/g;
const pdfText = (s) => String(s ?? '').replace(NON_LATIN, '?');
const money = (n) => `Rs ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso) => DateTime.fromISO(iso).toFormat('d LLL yyyy');

/** Builds the whole PDF and returns the finished document stream; pipe it to the response. */
export function expensesPdf(expenses, { patientName, from, to, category }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Healthcare expenses', Author: env.APP_NAME } });
  const left = 50;
  const width = doc.page.width - 100;
  const bottom = () => doc.page.height - 60;
  let replaced = false;
  const text = (s) => {
    const out = pdfText(s);
    if (out !== String(s ?? '')) replaced = true;
    return out;
  };

  if (!env.isProduction) {
    const stamp = () => doc.save().fontSize(8).fillColor('#b91c1c').text('DEVELOPMENT BUILD — SYNTHETIC DATA ONLY', left, 30, { width, align: 'center' }).restore();
    stamp();
    doc.on('pageAdded', stamp);
  }

  doc.fillColor('#0f172a').fontSize(18).text(env.APP_NAME, left, 50);
  doc.fontSize(13).text('Healthcare expenses');
  doc.moveDown(0.4).fontSize(10).fillColor('#334155');
  doc.text(`Name: ${text(patientName)}`);
  const period = from || to ? `${from ? day(from) : 'the start'} to ${to ? day(to) : 'today'}` : 'All records';
  doc.text(`Period: ${period}${category ? ` · Category: ${EXPENSE_CATEGORIES[category]}` : ''}`);
  doc.text(`Generated: ${DateTime.now().setZone(env.DEFAULT_TIMEZONE).toFormat('d LLL yyyy, h:mm a')} (Nepal time)`);
  doc.moveDown(0.4).fillColor('#64748b').fontSize(9).text('These are amounts recorded in your account. This statement is not a receipt, an invoice or an official bill.', { width });

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const byCategory = new Map();
  for (const e of expenses) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);

  doc.moveDown().fillColor('#0f172a').fontSize(11).text(`Total: ${money(total)} across ${expenses.length} record${expenses.length === 1 ? '' : 's'}`);
  doc.moveDown(0.3).fontSize(9);
  for (const [cat, amount] of [...byCategory.entries()].sort((a, b) => b[1] - a[1])) {
    doc.text(`${EXPENSE_CATEGORIES[cat]}: ${money(amount)}`, { indent: 10 });
  }

  // Table: date | category | details | amount
  const cols = [{ w: 70, label: 'Date' }, { w: 110, label: 'Category' }, { w: width - 70 - 110 - 85, label: 'Details' }, { w: 85, label: 'Amount', align: 'right' }];
  const drawRow = (cells, { bold = false } = {}) => {
    const heights = cells.map((c, i) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).heightOfString(c, { width: cols[i].w - 6 }));
    const h = Math.max(...heights) + 6;
    if (doc.y + h > bottom()) doc.addPage();
    const y = doc.y;
    let x = left;
    cells.forEach((c, i) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#0f172a').text(c, x + 3, y + 3, { width: cols[i].w - 6, align: cols[i].align ?? 'left' });
      x += cols[i].w;
    });
    doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
    doc.x = left;
    doc.y = y + h;
  };
  doc.moveDown();
  drawRow(cols.map((c) => c.label), { bold: true });
  for (const e of expenses) {
    const details = [e.description, e.providerName, linksText(e), e.source === 'pharmacy_order' ? sourceText(e) : null].filter(Boolean).map(text).join('\n') || '—';
    drawRow([day(e.date), EXPENSE_CATEGORIES[e.category], details, money(e.amount)]);
  }
  if (!expenses.length) doc.font('Helvetica').fontSize(10).text('No expenses in this period.', left);
  if (replaced) {
    doc.moveDown().font('Helvetica').fontSize(8).fillColor('#64748b').text('Text in scripts other than Latin (for example Nepali) is shown as "?" in this PDF. The CSV export keeps it.', left, doc.y, { width });
  }
  doc.end();
  return doc;
}
