import { z } from 'zod';
import {
  email,
  password,
  phone,
  optionalPhone,
  requiredText,
  text,
  geoPointInput,
  objectId,
  timeOfDay,
  webUrl,
} from '../../common/validation.js';
import { NEPAL_PROVINCES, PROVINCE_NAMES, isDistrictInProvince } from '../../common/nepal.js';
import { ALL_ORG_TYPES, ORG_TYPE_PERMISSIONS } from '../../common/permissions.js';

const website = z
  .union([z.literal('').transform(() => undefined), webUrl('Enter a full web address, e.g. https://example.org', 300)])
  .optional();

export const orgAddressSchema = z
  .object({
    line1: text(200).optional(),
    locality: text(120).optional(),
    ward: text(10).optional(),
    municipality: requiredText(120, 'Municipality'),
    district: requiredText(80, 'District'),
    province: z.enum(PROVINCE_NAMES, { error: 'Choose a province' }),
    postalCode: text(12).optional(),
  })
  .refine((a) => isDistrictInProvince(a.district, a.province), {
    message: 'This district is not in the selected province',
    path: ['district'],
  })
  .transform((a) => ({ ...a, country: 'NP' }));

const openingHour = z
  .object({ dayOfWeek: z.number().int().min(0).max(6), open: timeOfDay.optional(), close: timeOfDay.optional(), closed: z.boolean().default(false) })
  .refine((h) => h.closed || (h.open && h.close && h.open < h.close), { message: 'Opening time must be before closing time' });

const contactSchema = z.object({
  phone,
  emergencyPhone: optionalPhone,
  email,
  website,
});

const orgCoreFields = {
  name: requiredText(160, 'Organization name'),
  registrationNumber: requiredText(80, 'Registration number'),
  registrationAuthority: text(160).optional(),
  description: text(3000).optional(),
  contact: contactSchema,
  address: orgAddressSchema,
  location: geoPointInput.optional(),
  is24x7: z.boolean().optional(),
  operatingHours: z.array(openingHour).max(7).optional(),
};

export const hospitalInitSchema = z.object({
  hospitalType: z.enum(['government', 'private', 'community', 'teaching', 'nonprofit', 'other']).default('private'),
});

const pharmacistSchema = z.object({
  name: text(120).optional(),
  registrationNumber: text(60).optional(),
  phone: optionalPhone,
});

export const pharmacyInitSchema = z.object({
  licenseNumber: requiredText(80, 'Pharmacy licence number'),
  ownerName: text(120).optional(),
  responsiblePharmacist: pharmacistSchema.optional(),
});

const organizationInput = z
  .object({
    organization: z.object({ type: z.enum(ALL_ORG_TYPES), ...orgCoreFields }),
    hospital: hospitalInitSchema.optional(),
    pharmacy: pharmacyInitSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.organization.type === 'pharmacy' && !v.pharmacy) {
      ctx.addIssue({ code: 'custom', path: ['pharmacy', 'licenseNumber'], message: 'Pharmacy licence number is required' });
    }
  });

/** For a signed-in user registering an organisation. */
export const createOrganizationSchema = organizationInput;

/** Public registration: the administrator's personal account is created at the same time. */
export const registerOrganizationSchema = z
  .object({
    account: z.object({
      name: requiredText(120, 'Your full name'),
      email,
      phone,
      password,
      acceptTerms: z.literal(true, { error: 'You must accept the terms and privacy policy' }),
    }),
  })
  .and(organizationInput);

export const updateOrganizationSchema = z
  .object({
    name: orgCoreFields.name,
    registrationNumber: orgCoreFields.registrationNumber,
    registrationAuthority: orgCoreFields.registrationAuthority,
    description: orgCoreFields.description,
    contact: contactSchema.partial(),
    address: orgAddressSchema,
    location: geoPointInput,
    is24x7: z.boolean(),
    operatingHours: z.array(openingHour).max(7),
  })
  .partial();

export const hospitalDetailsSchema = z
  .object({
    hospitalType: hospitalInitSchema.shape.hospitalType,
    departments: z
      .array(z.object({ name: requiredText(120, 'Department name'), description: text(500).optional(), phone: optionalPhone }))
      .max(60),
    services: z.array(requiredText(120, 'Service')).max(100),
    emergency: z.object({
      available: z.boolean(),
      is24x7: z.boolean().default(false),
      phone: optionalPhone,
      notes: text(500).optional(),
    }),
    totalBeds: z.number().int().min(0).max(10000).optional(),
  })
  .partial();

export const pharmacyDetailsSchema = z
  .object({
    licenseNumber: pharmacyInitSchema.shape.licenseNumber,
    licenseExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((v) => new Date(`${v}T00:00:00Z`)),
    ownerName: text(120).optional(),
    responsiblePharmacist: pharmacistSchema,
    homeDelivery: z.boolean(),
  })
  .partial();

const allPermissions = [...new Set(Object.values(ORG_TYPE_PERMISSIONS).flat())];

export const inviteStaffSchema = z.object({
  email,
  role: z.string().min(1).max(40),
  permissions: z.array(z.enum(allPermissions)).max(20).optional(),
  title: text(80).optional(),
});

export const updateStaffSchema = z
  .object({
    role: z.string().min(1).max(40),
    permissions: z.array(z.enum(allPermissions)).max(20),
    title: text(80).optional(),
  })
  .partial();

export const orgParams = z.object({ orgId: objectId });
export const orgMemberParams = z.object({ orgId: objectId, membershipId: objectId });
export const orgFileParams = z.object({ orgId: objectId, fileId: objectId });
export const membershipParams = z.object({ membershipId: objectId });

export { NEPAL_PROVINCES };
