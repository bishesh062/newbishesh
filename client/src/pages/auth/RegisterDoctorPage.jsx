import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, CheckboxField, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { api, apiErrorMessage } from '../../services/api.js';
import { applyServerErrors, compact, emailSchema, passwordSchema, phoneSchema, requiredText } from '../../utils/validation.js';
import { AuthCard } from './AuthCard.jsx';
import { RegistrationSuccess } from './RegisterPatientPage.jsx';

const schema = z
  .object({
    name: requiredText('Full name', 120),
    email: emailSchema,
    phone: phoneSchema,
    licenseNumber: requiredText('Medical registration number', 60),
    specialization: requiredText('Specialization'),
    experienceYears: z.union([z.literal(''), z.coerce.number().int().min(0).max(70)]).optional(),
    password: passwordSchema,
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, { error: 'Please accept the terms to continue' }),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

export default function RegisterDoctorPage() {
  useDocumentTitle('Doctor registration');
  const { data: meta } = useMeta();
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState, setError: setFieldError } = useForm({ resolver: zodResolver(schema), defaultValues: { acceptTerms: false } });

  const onSubmit = async ({ confirmPassword, experienceYears, ...values }) => {
    setError(null);
    try {
      await api.post('/auth/register/doctor', compact({ ...values, experienceYears: experienceYears === '' ? undefined : experienceYears }));
      setDone(values.email);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError)) setError(apiErrorMessage(err));
    }
  };

  if (done) {
    return (
      <AuthCard title="Check your email">
        <RegistrationSuccess
          email={done}
          extra="Next: sign in, complete your professional profile and upload your licence. A platform administrator verifies every doctor before they appear in search or can issue prescriptions."
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Register as a doctor"
      subtitle="Your account stays unverified until an administrator checks your Nepal Medical Council registration."
      footer={<>Already registered? <Link to="/login" className="font-medium text-brand-700 hover:underline">Sign in</Link></>}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Full name" autoComplete="name" required {...register('name')} error={formState.errors.name?.message} />
        <TextField label="Email" type="email" autoComplete="email" required {...register('email')} error={formState.errors.email?.message} />
        <TextField label="Mobile number" type="tel" required placeholder="98XXXXXXXX" {...register('phone')} error={formState.errors.phone?.message} />
        <TextField label="Medical registration (NMC) number" required {...register('licenseNumber')} error={formState.errors.licenseNumber?.message} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Specialization" required placeholder="Choose…" options={meta?.specializations ?? []} {...register('specialization')} error={formState.errors.specialization?.message} />
          <TextField label="Years of experience" type="number" min="0" max="70" {...register('experienceYears')} error={formState.errors.experienceYears?.message} />
        </div>
        <TextField label="Password" type="password" autoComplete="new-password" required {...register('password')} error={formState.errors.password?.message} />
        <TextField label="Confirm password" type="password" autoComplete="new-password" required {...register('confirmPassword')} error={formState.errors.confirmPassword?.message} />
        <CheckboxField
          label={<>I confirm these details are accurate and agree to the <Link to="/terms" className="text-brand-700 underline">terms</Link>.</>}
          {...register('acceptTerms')}
          error={formState.errors.acceptTerms?.message}
        />
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>Register</Button>
      </form>
    </AuthCard>
  );
}
