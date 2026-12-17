import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, TextField } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { emailSchema } from '../../utils/validation.js';
import { AuthCard } from './AuthCard.jsx';

const schema = z.object({ email: emailSchema, password: z.string().min(1, 'Enter your password') });

/** Only allow redirects to paths inside this app (prevents open-redirect abuse). */
function safeNext(next) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(schema) });

  const onSubmit = async (values) => {
    setError(null);
    try {
      const account = await login(values);
      const next = safeNext(params.get('next'));
      if (next) return navigate(next, { replace: true });
      if (account.portals.length === 1) return navigate(account.portals[0].path, { replace: true });
      return navigate('/portals', { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  };

  return (
    <AuthCard
      title="Sign in"
      subtitle="One account for patients, doctors, hospital and pharmacy staff."
      footer={
        <>
          New here? <Link className="font-medium text-brand-700 hover:underline" to="/register">Create a patient account</Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Email" type="email" autoComplete="email" required {...register('email')} error={formState.errors.email?.message} />
        <TextField label="Password" type="password" autoComplete="current-password" required {...register('password')} error={formState.errors.password?.message} />
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">Forgot password?</Link>
        </div>
        <Button type="submit" className="w-full" loading={formState.isSubmitting}>Sign in</Button>
      </form>
      <div className="mt-6 border-t border-slate-100 pt-4 text-center text-sm text-slate-600">
        Are you a doctor or an organization?{' '}
        <Link to="/register/doctor" className="font-medium text-brand-700 hover:underline">Doctor registration</Link> ·{' '}
        <Link to="/register/organization" className="font-medium text-brand-700 hover:underline">Hospital / pharmacy registration</Link>
      </div>
    </AuthCard>
  );
}
