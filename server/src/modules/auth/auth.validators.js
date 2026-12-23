import { z } from 'zod';
import { email, password, phone, isoDate, requiredText, text } from '../../common/validation.js';
import { activeSpecialization } from '../specializations/specialization.schema.js';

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
  specialization: activeSpecialization(),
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

// ----- Two-factor sign-in -----
const totpCode = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your app');
const recoveryCode = z.string().trim().min(10, 'Enter a recovery code').max(20);
const currentPassword = z.string().min(1, 'Enter your password').max(128);
const oneFactor = (schema) =>
  schema.refine((v) => Boolean(v.code) !== Boolean(v.recoveryCode), { message: 'Enter a code from your app or a recovery code', path: ['code'] });

export const mfaLoginSchema = oneFactor(z.object({ mfaToken: z.string().min(16).max(200), code: totpCode.optional(), recoveryCode: recoveryCode.optional() }));
export const mfaSetupSchema = z.object({ password: currentPassword });
export const mfaEnableSchema = z.object({ code: totpCode });
export const mfaConfirmSchema = oneFactor(z.object({ password: currentPassword, code: totpCode.optional(), recoveryCode: recoveryCode.optional() }));
