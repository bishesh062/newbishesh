/**
 * Bookable time slots, computed from a doctor's weekly sessions in Nepal time, minus time off,
 * already-booked appointments and anything starting within the next hour.
 */
import { DateTime } from 'luxon';
import { Appointment } from './appointment.model.js';
import { Organization } from '../organizations/organization.model.js';
import { DoctorAffiliation } from '../affiliations/affiliation.model.js';
import { env } from '../../config/env.js';

export const BOOKING_LEAD_MINUTES = 60;
export const MAX_DAYS_AHEAD = 60;
export const MAX_RANGE_DAYS = 31;

const dateKey = (d) => d.toISOString().slice(0, 10);

export async function computeSlots(profile, { from, to, now = new Date() }) {
  const zone = env.DEFAULT_TIMEZONE;
  const today = DateTime.fromJSDate(now, { zone }).startOf('day');
  let start = DateTime.fromISO(from, { zone }).startOf('day');
  let end = DateTime.fromISO(to, { zone }).endOf('day');
  if (!start.isValid || !end.isValid) return [];
  if (start < today) start = today;
  const lastDay = today.plus({ days: MAX_DAYS_AHEAD }).endOf('day');
  if (end > lastDay) end = lastDay;
  if (end.diff(start, 'days').days > MAX_RANGE_DAYS) end = start.plus({ days: MAX_RANGE_DAYS }).endOf('day');
  if (end < start || !profile.availability?.length) return [];

  const earliest = DateTime.fromJSDate(now, { zone }).plus({ minutes: BOOKING_LEAD_MINUTES });
  const booked = await Appointment.find({ practitioner: profile.user, slotHeld: true, startAt: { $lt: end.toJSDate() }, endAt: { $gt: start.toJSDate() } })
    .select('startAt endAt')
    .lean();
  const timeOff = (profile.timeOff ?? []).map((t) => ({ from: dateKey(t.from), to: dateKey(t.to) }));

  // Sessions at a hospital count only while that hospital is verified and the affiliation is active.
  const orgIds = [...new Set(profile.availability.filter((b) => b.organization).map((b) => String(b.organization)))];
  const orgs = new Map();
  if (orgIds.length) {
    const [orgDocs, affs] = await Promise.all([
      Organization.find({ _id: { $in: orgIds }, verificationStatus: 'verified' }).select('name address.district address.municipality').lean(),
      DoctorAffiliation.find({ practitioner: profile.user, organization: { $in: orgIds }, status: 'active' }).select('organization').lean(),
    ]);
    const activeSet = new Set(affs.map((a) => String(a.organization)));
    for (const o of orgDocs) if (activeSet.has(String(o._id))) orgs.set(String(o._id), { id: String(o._id), name: o.name, district: o.address?.district ?? null });
  }

  const slots = [];
  for (let day = start; day <= end; day = day.plus({ days: 1 })) {
    const dayKey = day.toISODate();
    if (timeOff.some((t) => dayKey >= t.from && dayKey <= t.to)) continue;
    const dow = day.weekday % 7; // luxon: Monday=1 … Sunday=7; ours: Sunday=0 … Saturday=6
    for (const block of profile.availability) {
      if (block.dayOfWeek !== dow) continue;
      const org = block.organization ? orgs.get(String(block.organization)) : null;
      if (block.organization && !org) continue;
      const [sh, sm] = block.startTime.split(':').map(Number);
      const [eh, em] = block.endTime.split(':').map(Number);
      const blockEnd = day.set({ hour: eh, minute: em });
      for (let s = day.set({ hour: sh, minute: sm }); s.plus({ minutes: block.slotMinutes }) <= blockEnd; s = s.plus({ minutes: block.slotMinutes })) {
        const e = s.plus({ minutes: block.slotMinutes });
        if (s < earliest) continue;
        const startMs = s.toMillis();
        const endMs = e.toMillis();
        if (booked.some((b) => b.startAt.getTime() < endMs && b.endAt.getTime() > startMs)) continue;
        slots.push({ startAt: s.toUTC().toISO(), endAt: e.toUTC().toISO(), mode: block.mode, organization: org });
      }
    }
  }
  return slots.sort((a, b) => a.startAt.localeCompare(b.startAt));
}
