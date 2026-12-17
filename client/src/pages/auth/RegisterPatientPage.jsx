import { useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MailCheck } from 'lucide-react';
import { Alert, Button, CheckboxField, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { api, apiErrorMessage } from '../../services/api.js';
import { applyServerErrors, compact, emailSchema, passwordSchema, phoneSchema, requiredText } from '../../utils/validation.js';
import { AuthCard } from './AuthCard.jsx';

const schema = z
  .object({
    name: requiredText('Full name', 120),
    email: emailSchema,
    phone: phoneSchema,
    dateOfBirth: z.string().optional(),
    sex: z.string().optional(),
    password: passwordSchema,
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, { error: 'Please accept the terms to continue' }),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

export function RegistrationSuccess({ email, extra }) {
  return (
    <div className="space-y-4 text-center">
      <MailCheck className="mx-auto h-12 w-12 text-brand-700" aria-hidden="true" />
      <p className="text-slate-700">
        We sent a verification link to <strong>{email}</strong>. Open it to verify your email address.
      </p>
      {extra && <p className="text-sm text-slate-600">{extra}</p>}
      <Button to="/login" className="w-full">Continue to sign in</Button>
    </div>
  );
}

export default function RegisterPatientPage() {
  useDocumentTitle('Create account');
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { acceptTerms: false } });
  const { register, handleSubmit, formState, setError: setFieldError } = form;

  const onSubmit = async ({ confirmPassword, ...values }) => {
    setError(null);
    try {
      await api.post('/auth/register', compact(values));
      setDone(values.email);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError)) setError(apiErrorMessage(err));
    }
  };

  if (done) {
    return (
      <AuthCard title="Check your email">
        <RegistrationSuccess email={done} />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create a patient account"
      subtitle="Book appointments, keep your health records and receive prescriptions in one place."
      footer={<>Already have an account? <Link to="/login" className="font-medium text-brand-700 hover:underline">Sign in</Link></>}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Full name" autoComplete="name" required {...register('name')} error={formState.errors.name?.message} />
        <TextField label="Email" type="email" autoComplete="email" required {...register('email')} error={formState.errors.email?.message} />
        <TextField label="Mobile number" type="tel" autoComplete="tel" placeholder="98XXXXXXXX" required hint="Nepali numbers are saved with +977." {...register('phone')} error={formState.errors.phone?.message} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Date of birth" type="date" {...register('dateOfBirth')} error={formState.errors.dateOfBirth?.message} />
          <SelectField
            label="Sex"
            placeholder="Prefer not to say"
            options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'other', label: 'Other' }]}
            {...register('sex')}
          />
        </div>
        <TextField label="Password" type="password" autoComplete="new-password" required hint="At least 8 characters with letters and numbers." {...register('password')} error={formState.errors.password?.message} />
        <TextField label="Confirm password" type="password" autoComplete="new-password" required {...register('confirmPassword')} error={formState.errors.confirmPassword?.message} />
        <CheckboxField
          label={<>I agree to the <Link to="/terms" className="text-brand-700 underline">terms</Link> and <Link to="/privacy" className="text-brand-700 underline">privacy policy</Link>.</>}
          {...register('acceptTerms')}
          error={formState.errors.acceptTerms?.message}
        />
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>Create account</Button>
      </form>
    </AuthCard>
  );
}
