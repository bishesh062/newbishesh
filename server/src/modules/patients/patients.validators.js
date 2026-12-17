import { z } from 'zod';
import { isoDate, isoDateUpToToday, optionalPhone, phone, requiredText, text } from '../../common/validation.js';
import { PROVINCE_NAMES, isDistrictInProvince } from '../../common/nepal.js';

export const updatePatientProfileSchema = z
  .object({
    dateOfBirth: isoDateUpToToday('Date of birth cannot be in the future'),
    sex: z.enum(['female', 'male', 'other', 'prefer_not_to_say']),
    bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown']),
    address: z
      .object({
        line1: text(200).optional(),
        locality: text(120).optional(),
        ward: text(10).optional(),
        municipality: text(120).optional(),
        district: text(80).optional(),
        province: z.enum(PROVINCE_NAMES).optional(),
      })
      .refine((a) => !a.district || !a.province || isDistrictInProvince(a.district, a.province), {
        message: 'This district is not in the selected province',
        path: ['district'],
      }),
  })
  .partial();

export const LIST_SCHEMAS = {
  'emergency-contacts': {
    field: 'emergencyContacts',
    schema: z.array(z.object({ name: requiredText(120, 'Name'), relationship: text(60).optional(), phone })).max(5),
  },
  allergies: {
    field: 'allergies',
    schema: z
      .array(z.object({ substance: requiredText(120, 'Allergy'), reaction: text(300).optional(), severity: z.enum(['mild', 'moderate', 'severe', 'unknown']).default('unknown') }))
      .max(50),
  },
  conditions: {
    field: 'conditions',
    schema: z
      .array(z.object({ name: requiredText(160, 'Condition'), status: z.enum(['active', 'managed', 'resolved']).default('active'), since: isoDate.optional(), notes: text(500).optional() }))
      .max(50),
  },
  medications: {
    field: 'currentMedications',
    schema: z
      .array(z.object({ name: requiredText(160, 'Medicine'), dose: text(80).optional(), frequency: text(80).optional(), startedOn: isoDate.optional(), notes: text(300).optional() }))
      .max(50),
  },
  history: {
    field: 'pastHistory',
    schema: z.array(z.object({ type: z.enum(['surgery', 'hospitalization', 'vaccination', 'other']).default('other'), description: requiredText(300, 'Description'), date: isoDate.optional() })).max(100),
  },
};

export { optionalPhone };
