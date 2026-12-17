import { z } from 'zod';
import { email, password, phone, isoDate, requiredText, text } from '../../common/validation.js';
import { SPECIALIZATIONS } from '../practitioners/specializations.js';

const acceptTerms = z.literal(true, { error: 'You must accept the terms and privacy policy' });

const baseAccount = {
  name: requiredText(120, 'Full name'),
  email,
  phone,
  password,
  acceptTerms,
};

export const registerPatientSchema = z.object({
  ...baseAccount,
  dateOfBirth: isoDate.optional(),
  sex: z.enum(['female', 'male', 'other', 'prefer_not_to_say']).optional(),
});

export const registerDoctorSchema = z.object({
  ...baseAccount,
  licenseNumber: requiredText(60, 'Medical registration number'),
  licenseCouncil: text(120).optional(),
  specialization: z.enum(SPECIALIZATIONS, { error: 'Choose a specialization from the list' }),
  experienceYears: z.number().int().min(0).max(70).optional(),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(128),
});

export const tokenSchema = z.object({ token: z.string().min(16).max(200) });

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({ token: z.string().min(16).max(200), password });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(128),
  newPassword: password,
});

export const sessionParamsSchema = z.object({ sessionId: z.string().regex(/^[a-f\d]{24}$/i) });
