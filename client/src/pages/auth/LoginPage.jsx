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

/**
 * Second step for accounts with two-factor sign-in: a 6-digit code from the authenticator app, or
 * one of the recovery codes.
 */
function SecondFactor({ mfaToken, onDone, onRestart }) {
  const { verifyMfa } = useAuth();
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const clean = value.trim();
    if (!useRecovery && !/^\d{6}$/.test(clean.replace(/\s/g, ''))) return setError('Enter the 6-digit code from your app.');
    if (useRecovery && clean.length < 10) return setError('Enter one of your recovery codes.');
    setBusy(true);
    try {
      onDone(await verifyMfa({ mfaToken, ...(useRecovery ? { recoveryCode: clean } : { code: clean.replace(/\s/g, '') }) }));
    } catch (err) {
      if (err?.response?.data?.error?.code === 'MFA_CHALLENGE_EXPIRED') return onRestart(apiErrorMessage(err));
      setError(apiErrorMessage(err));
      setValue('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <p className="text-sm text-slate-700">
        {useRecovery ? 'Enter one of the recovery codes you saved when you turned on two-factor sign-in. Each code works once.' : 'Open your authenticator app and enter the 6-digit code it shows for this account.'}
      </p>
      {useRecovery ? (
        <TextField key="recovery" label="Recovery code" autoComplete="off" autoCapitalize="characters" spellCheck={false} required value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      ) : (
        <TextField key="code" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      )}
      <Button type="submit" className="w-full" loading={busy}>Verify and sign in</Button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => { setUseRecovery(!useRecovery); setValue(''); setError(null); }}>
          {useRecovery ? 'Use a code from the app instead' : 'Use a recovery code instead'}
        </button>
        <button type="button" className="font-medium text-slate-600 hover:underline" onClick={() => onRestart(null)}>Start again</button>
      </div>
      <p className="text-xs text-slate-600">Lost your phone and your recovery codes? Contact support; your identity is checked before two-factor sign-in is reset.</p>
    </form>
  );
}

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const { login, startSession } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState(null);
  const [mfaToken, setMfaToken] = useState(null);
  const [usedRecovery, setUsedRecovery] = useState(null); // sign-in result held until the notice is read
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(schema) });

  const goOn = (account) => {
    const next = safeNext(params.get('next'));
    if (next) return navigate(next, { replace: true });
    if (account.portals.length === 1) return navigate(account.portals[0].path, { replace: true });
    return navigate('/portals', { replace: true });
  };

  const onSubmit = async (values) => {
    setError(null);
    try {
      const result = await login(values);
      if (result.mfaRequired) return setMfaToken(result.mfaToken);
      return goOn(result);
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  };

  if (usedRecovery) {
    return (
      <AuthCard title="Signed in with a recovery code">
        <div className="space-y-4">
          <Alert tone={usedRecovery.recoveryCodesLeft <= 3 ? 'warning' : 'info'}>
            That recovery code no longer works. You have {usedRecovery.recoveryCodesLeft} left. If you lost your phone, make new recovery codes or set up two-factor sign-in again in Account settings.
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => { startSession(usedRecovery); navigate('/account', { replace: true }); }}>Account settings</Button>
            <Button variant="secondary" onClick={() => goOn(startSession(usedRecovery))}>Continue</Button>
          </div>
        </div>
      </AuthCard>
    );
  }

  if (mfaToken) {
    return (
      <AuthCard title="Two-factor sign-in" subtitle="Your password was right. One more step.">
        <SecondFactor
          mfaToken={mfaToken}
          onDone={(result) => (result.recoveryCodesLeft !== undefined ? setUsedRecovery(result) : goOn(startSession(result)))}
          onRestart={(message) => { setMfaToken(null); setError(message); }}
        />
      </AuthCard>
    );
  }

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
