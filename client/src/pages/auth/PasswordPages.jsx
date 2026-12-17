import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { api, apiErrorMessage } from '../../services/api.js';
import { emailSchema, passwordSchema } from '../../utils/validation.js';
import { AuthCard } from './AuthCard.jsx';

export function ForgotPasswordPage() {
  useDocumentTitle('Forgot password');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(z.object({ email: emailSchema })) });

  const onSubmit = async (values) => {
    setError(null);
    try {
      await api.post('/auth/forgot-password', values);
      setSent(true);
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  };

  return (
    <AuthCard title="Reset your password" footer={<Link to="/login" className="font-medium text-brand-700 hover:underline">Back to sign in</Link>}>
      {sent ? (
        <Alert tone="success">If an account exists for that email, we sent a reset link. It expires in 1 hour.</Alert>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="Email" type="email" autoComplete="email" required {...register('email')} error={formState.errors.email?.message} />
          <Button type="submit" className="w-full" loading={formState.isSubmitting}>Send reset link</Button>
        </form>
      )}
    </AuthCard>
  );
}

const resetSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

export function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const [params] = useSearchParams();
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(resetSchema) });

  const onSubmit = async ({ password }) => {
    setError(null);
    try {
      await api.post('/auth/reset-password', { token: params.get('token'), password });
      setDone(true);
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  };

  return (
    <AuthCard title="Choose a new password">
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">Your password has been reset. All devices were signed out.</Alert>
          <Button to="/login" className="w-full">Sign in</Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField label="New password" type="password" autoComplete="new-password" required {...register('password')} error={formState.errors.password?.message} />
          <TextField label="Confirm new password" type="password" autoComplete="new-password" required {...register('confirmPassword')} error={formState.errors.confirmPassword?.message} />
          <Button type="submit" className="w-full" loading={formState.isSubmitting}>Reset password</Button>
        </form>
      )}
    </AuthCard>
  );
}
