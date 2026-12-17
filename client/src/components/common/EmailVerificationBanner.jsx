import { useState } from 'react';
import { Alert, Button } from '../ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { api, apiErrorMessage } from '../../services/api.js';

export function EmailVerificationBanner() {
  const { user } = useAuth();
  const [state, setState] = useState({ sending: false, message: null, error: null });
  if (!user || user.emailVerified) return null;

  const resend = async () => {
    setState({ sending: true, message: null, error: null });
    try {
      await api.post('/auth/resend-verification');
      setState({ sending: false, message: 'Verification email sent. Check your inbox.', error: null });
    } catch (err) {
      setState({ sending: false, message: null, error: apiErrorMessage(err) });
    }
  };

  return (
    <Alert
      tone="warning"
      title="Please verify your email address"
      className="mb-6"
      action={
        <Button size="sm" variant="secondary" onClick={resend} loading={state.sending}>
          Resend email
        </Button>
      }
    >
      Some features — booking appointments, ordering medicines and sharing records — unlock after you confirm {user.email}.
      {state.message && <span className="mt-1 block font-medium">{state.message}</span>}
      {state.error && <span className="mt-1 block font-medium text-red-800">{state.error}</span>}
    </Alert>
  );
}
