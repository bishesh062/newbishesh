import { z } from 'zod';
import { objectId, optionalPhone, paginationQuery, requiredText, text, timeOfDay, geoPointInput, moneyToMinor, isoDate } from '../../common/validation.js';
import { PROVINCE_NAMES, isDistrictInProvince } from '../../common/nepal.js';
import { activeSpecialization } from '../specializations/specialization.schema.js';

const qualification = z.object({
  degree: requiredText(120, 'Degree'),
  institution: text(200).optional(),
  year: z.number().int().min(1950).max(new Date().getFullYear()).optional(),
});

const practiceAddress = z
  .object({
    line1: text(200).optional(),
    municipality: text(120).optional(),
    district: text(80).optional(),
    province: z.enum(PROVINCE_NAMES).optional(),
  })
  .refine((a) => !a.district || !a.province || isDistrictInProvince(a.district, a.province), {
    message: 'This district is not in the selected province',
    path: ['district'],
  });

/**
 * The title ("Dr.", "Prof. Dr.") is stored separately and shown before the name, so a name typed
 * as "Dr. Ram Sharma" is stored as "Ram Sharma" (otherwise it would read "Dr. Dr. Ram Sharma").
 */
export function withoutDoctorTitle(name) {
  const stripped = String(name ?? '').replace(/^(?:(?:assoc(?:iate)?|asst|assistant)\.?\s*)?(?:prof(?:essor)?\.?\s*)?(?:dr\.?|doctor)\s+/i, '').trim();
  return stripped || String(name ?? '').trim();
}

export const updatePractitionerSchema = z
  .object({
    displayName: requiredText(140, 'Display name').transform(withoutDoctorTitle),
    title: z.enum(['Dr.', 'Prof. Dr.', 'Assoc. Prof. Dr.', 'Asst. Prof. Dr.']),
    licenseNumber: requiredText(60, 'Registration number'),
    licenseCouncil: text(120).optional(),
    specialization: activeSpecialization(),
    qualifications: z.array(qualification).max(15),
    experienceYears: z.number().int().min(0).max(70),
    bio: text(2000).optional(),
    languages: z.array(requiredText(40, 'Language')).max(10),
    consultationFee: moneyToMinor,
    consultationModes: z.array(z.enum(['in_person', 'online'])).min(1).max(2),
    practiceAddress,
    practiceLocation: geoPointInput,
    contactPhone: optionalPhone,
  })
  .partial();

export const createPractitionerProfileSchema = z.object({
  licenseNumber: requiredText(60, 'Registration number'),
  licenseCouncil: text(120).optional(),
  specialization: activeSpecialization(),
  experienceYears: z.number().int().min(0).max(70).optional(),
});

const session = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: timeOfDay,
    endTime: timeOfDay,
    slotMinutes: z.number().int().min(10).max(120).default(20),
    mode: z.enum(['in_person', 'online']).default('in_person'),
    organization: objectId.optional(),
  })
  .refine((s) => s.startTime < s.endTime, { message: 'Start time must be before end time', path: ['endTime'] });

export const availabilitySchema = z
  .object({
    availability: z.array(session).max(42),
    timeOff: z
      .array(z.object({ from: isoDate, to: isoDate, reason: text(200).optional() }).refine((t) => t.from <= t.to, { message: '"From" must be on or before "to"', path: ['to'] }))
      .max(50)
      .default([]),
  })
  .superRefine((v, ctx) => {
    // No overlapping sessions on the same day.
    const byDay = new Map();
    v.availability.forEach((s, i) => {
      const list = byDay.get(s.dayOfWeek) ?? [];
      for (const other of list) {
        if (s.startTime < other.endTime && other.startTime < s.endTime) {
          ctx.addIssue({ code: 'custom', path: ['availability', i, 'startTime'], message: 'This session overlaps another session on the same day' });
        }
      }
      list.push(s);
      byDay.set(s.dayOfWeek, list);
    });
  });

export const searchDoctorsQuery = paginationQuery.extend({
  q: z.string().trim().max(80).optional(),
  specialization: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  hospitalId: objectId.optional(),
  mode: z.enum(['in_person', 'online']).optional(),
});

export const idParams = z.object({ id: objectId });
export const fileParams = z.object({ fileId: objectId });
