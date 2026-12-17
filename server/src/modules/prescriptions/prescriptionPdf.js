/**
 * Renders a prescription as a PDF. Outside production every page carries a clear
 * "not valid for dispensing" notice so development output cannot be mistaken for the real thing.
 */
import PDFDocument from 'pdfkit';
import { DateTime } from 'luxon';
import { env } from '../../config/env.js';

const fmt = (d, pattern = 'd LLL yyyy') => DateTime.fromJSDate(new Date(d), { zone: env.DEFAULT_TIMEZONE }).toFormat(pattern);

export function renderPrescriptionPdf(p, { patientAge, patientSex } = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Prescription ${p.referenceCode} v${p.version}`, Author: env.APP_NAME } });
  const width = doc.page.width - 100;

  const notice = !env.isProduction || p.isDemoData ? 'DEVELOPMENT / DEMO DOCUMENT — NOT VALID FOR DISPENSING' : null;
  const stamp = () => {
    if (!notice) return;
    doc.save().fontSize(9).fillColor('#b91c1c').text(notice, 50, 30, { width, align: 'center' }).restore();
  };
  stamp();
  doc.on('pageAdded', stamp);

  doc.fillColor('#0f172a').fontSize(18).text(env.APP_NAME, 50, 50);
  doc.fontSize(11).fillColor('#475569').text('Prescription');
  doc.moveDown(0.5);

  doc.fillColor('#0f172a').fontSize(10);
  doc.text(`Reference: ${p.referenceCode}   Version: ${p.version}`);
  doc.text(`Issued: ${fmt(p.issuedAt, 'd LLL yyyy, h:mm a')}   Valid until: ${fmt(p.validUntil)}`);
  if (p.status !== 'active') doc.fillColor('#b91c1c').text(`Status: ${p.status.toUpperCase()}${p.revokedReason ? ` — ${p.revokedReason}` : ''}`).fillColor('#0f172a');
  doc.moveDown();

  doc.fontSize(11).text('Doctor', { underline: true });
  doc.fontSize(10).text(`${p.doctor.title ? `${p.doctor.title} ` : ''}${p.doctor.displayName}${p.doctor.specialization ? `, ${p.doctor.specialization}` : ''}`);
  doc.text(`${p.doctor.licenseCouncil ?? 'Registration'} No. ${p.doctor.licenseNumber}`);
  if (p.organization) doc.text(p.organization.name);
  doc.moveDown();

  doc.fontSize(11).text('Patient', { underline: true });
  doc.fontSize(10).text([p.patient.name, patientAge != null ? `${patientAge} years` : null, patientSex ? patientSex.replaceAll('_', ' ') : null].filter(Boolean).join(', '));
  doc.moveDown();

  doc.fontSize(11).text('Medicines', { underline: true });
  doc.moveDown(0.3);
  p.items.forEach((item, i) => {
    doc.fontSize(10).font('Helvetica-Bold').text(`${i + 1}. ${item.name}${item.strength ? ` ${item.strength}` : ''}${item.form ? ` (${item.form})` : ''}`);
    doc.font('Helvetica');
    const line = [item.dose, item.route, item.frequency, item.asNeeded ? 'when needed' : null, item.durationDays ? `for ${item.durationDays} day${item.durationDays > 1 ? 's' : ''}` : null, item.quantity ? `Qty: ${item.quantity}` : null].filter(Boolean).join(' · ');
    doc.text(line, { indent: 14 });
    if (item.instructions) doc.fillColor('#475569').text(item.instructions, { indent: 14 }).fillColor('#0f172a');
    doc.moveDown(0.4);
  });
  if (p.notes) {
    doc.moveDown(0.5).fontSize(11).text('Notes', { underline: true });
    doc.fontSize(10).text(p.notes);
  }
  if (p.amendReason) doc.moveDown(0.5).fontSize(9).fillColor('#475569').text(`Amended: ${p.amendReason}`).fillColor('#0f172a');

  doc.moveDown(1.5);
  doc.fontSize(9).fillColor('#334155').text(p.attestation.statement);
  doc.text(`Attested electronically on ${fmt(p.attestation.attestedAt, 'd LLL yyyy, h:mm a')}.`);
  doc.moveDown(0.5);
  doc.fontSize(8).fillColor('#64748b').text(`Content fingerprint (SHA-256): ${p.attestation.contentHash}`);
  doc.text('This fingerprint lets the platform detect changes to the stored prescription. It is not a legally recognised digital signature. Do not use this prescription if it has been altered, or if its status is not active.');
  doc.end();
  return doc;
}
