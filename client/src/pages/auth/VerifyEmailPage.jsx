import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CheckCircle2 } from 'lucide-react';
import { Alert, Button, LoadingBlock } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { api, apiErrorMessage } from '../../services/api.js';
import { AuthCard } from './AuthCard.jsx';

export default function VerifyEmailPage() {
  useDocumentTitle('Verify email');
  const [params] = useSearchParams();
  const { isAuthenticated, reloadAccount } = useAuth();
  const token = params.get('token');
  const [state, setState] = useState(() => (token ? { status: 'working', message: null } : { status: 'error', message: 'This verification link is incomplete.' }));
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return; // React StrictMode runs effects twice in development; tokens are single-use.
    started.current = true;
    api
      .post('/auth/verify-email', { token })
      .then(async () => {
        setState({ status: 'done' });
        if (isAuthenticated) await reloadAccount().catch(() => {});
      })
      .catch((err) => setState({ status: 'error', message: apiErrorMessage(err) }));
  }, [token, isAuthenticated, reloadAccount]);

  return (
    <AuthCard title="Email verification">
      {state.status === 'working' && <LoadingBlock label="Verifying…" />}
      {state.status === 'done' && (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden="true" />
          <p>Your email address is verified. Thank you!</p>
          <Button to={isAuthenticated ? '/portals' : '/login'} className="w-full">{isAuthenticated ? 'Go to my dashboard' : 'Sign in'}</Button>
        </div>
      )}
      {state.status === 'error' && (
        <div className="space-y-4">
          <Alert tone="error">{state.message}</Alert>
          <p className="text-sm text-slate-600">Sign in and use “Resend email” on your dashboard to get a new link.</p>
          <Button to="/login" variant="secondary" className="w-full">Sign in</Button>
        </div>
      )}
    </AuthCard>
  );
}
