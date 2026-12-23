/**
 * Account settings: two-factor sign-in with an authenticator app. Set it up (QR code or key, then
 * a code), save the recovery codes (shown once), make new ones, or turn it off. Turning it off or
 * making new codes needs the password and a code.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Card, CheckboxField, LoadingBlock, TextField } from '../ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { api, apiErrorMessage, apiFieldErrors, unwrap } from '../../services/api.js';
import { formatDate } from '../../utils/format.js';

const mfaApi = {
  status: async () => unwrap(await api.get('/auth/mfa')),
  setup: async (body) => unwrap(await api.post('/auth/mfa/setup', body)),
  enable: async (body) => unwrap(await api.post('/auth/mfa/enable', body)),
  disable: async (body) => unwrap(await api.post('/auth/mfa/disable', body)),
  recoveryCodes: async (body) => unwrap(await api.post('/auth/mfa/recovery-codes', body)),
};

const groupKey = (secret) => secret.match(/.{1,4}/g).join(' ');

export function TwoFactorSection() {
  const status = useQuery({ queryKey: ['mfa-status'], queryFn: mfaApi.status });
  const [codes, setCodes] = useState(null); // recovery codes to show once
  const s = status.data;
  return (
    <Card title="Two-factor sign-in" description="Ask for a code from an authenticator app on your phone as well as your password, so a stolen password alone cannot open your account.">
      {status.isPending && <LoadingBlock />}
      {status.isError && <Alert tone="error">{apiErrorMessage(status.error)}</Alert>}
      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}
      {!codes && s && !s.enabled && !s.available && (
        <Alert tone="info">Two-factor sign-in is not available on this server yet. The operator has to configure it first.</Alert>
      )}
      {!codes && s && !s.enabled && s.available && <Setup onEnabled={setCodes} />}
      {!codes && s?.enabled && <Enabled status={s} onNewCodes={setCodes} />}
    </Card>
  );
}

function Setup({ onEnabled }) {
  const { reloadAccount } = useAuth();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState(null);
  const [qr, setQr] = useState(null);
  const start = useMutation({ mutationFn: () => mfaApi.setup({ password }), onSuccess: (data) => { setSetup(data); setPassword(''); } });
  const enable = useMutation({
    mutationFn: () => mfaApi.enable({ code: code.replace(/\s/g, '') }),
    onSuccess: async (data) => {
      onEnabled(data.recoveryCodes);
      queryClient.invalidateQueries({ queryKey: ['mfa-status'] });
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      await reloadAccount();
    },
  });

  useEffect(() => {
    if (!setup) return undefined;
    let live = true;
    // Drawn in the browser: the secret never goes to a QR-code service.
    import('qrcode').then(({ toDataURL }) => toDataURL(setup.otpauthUri, { margin: 1, width: 192 })).then((url) => live && setQr(url)).catch(() => live && setQr(null));
    return () => { live = false; };
  }, [setup]);

  if (!setup) {
    const fieldErrors = start.isError ? apiFieldErrors(start.error) : {};
    return (
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
        <p className="text-sm text-slate-700"><Badge tone="slate">Off</Badge> You will need an authenticator app, such as Google Authenticator, Microsoft Authenticator, Aegis or 1Password.</p>
        <TextField label="Your password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} />
        {start.isError && !fieldErrors.password && <Alert tone="error">{apiErrorMessage(start.error)}</Alert>}
        <Button type="submit" icon={ShieldCheck} loading={start.isPending} disabled={!password}>Set up two-factor sign-in</Button>
      </form>
    );
  }

  const fieldErrors = enable.isError ? apiFieldErrors(enable.error) : {};
  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); enable.mutate(); }}>
      <ol className="list-decimal space-y-3 pl-5 text-sm text-slate-700">
        <li>
          In your authenticator app, add an account and scan this QR code.
          <div className="mt-2">{qr ? <img src={qr} alt="QR code for your authenticator app" width="192" height="192" className="rounded border border-slate-200" /> : <span className="text-slate-500">Preparing the QR code…</span>}</div>
        </li>
        <li>
          Cannot scan it? Enter this key instead (time-based):
          <code className="mt-1 block w-fit rounded bg-slate-100 px-2 py-1 font-mono text-sm tracking-wider" aria-label="Setup key">{groupKey(setup.secret)}</code>
        </li>
        <li>Enter the 6-digit code the app now shows.</li>
      </ol>
      <TextField label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required value={code} onChange={(e) => setCode(e.target.value)} error={fieldErrors.code} />
      {enable.isError && !fieldErrors.code && <Alert tone="error">{apiErrorMessage(enable.error)}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={enable.isPending} disabled={!/^\d{6}$/.test(code.replace(/\s/g, ''))}>Turn on</Button>
        <Button variant="ghost" onClick={() => { setSetup(null); setCode(''); }}>Cancel</Button>
      </div>
      <p className="text-xs text-slate-600">Turning it on signs you out on your other devices.</p>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `Recovery codes for two-factor sign-in. Each code works once.\n\n${codes.join('\n')}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="space-y-4">
      <Alert tone="warning" title="Save your recovery codes now">
        If you lose your phone, a recovery code lets you sign in. Each works once. They are shown only now; keep them somewhere safe, away from your phone.
      </Alert>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5" aria-label="Recovery codes">
        {codes.map((c) => <li key={c} className="rounded bg-slate-100 px-2 py-1 text-center">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" icon={Download} onClick={download}>Download</Button>
        <Button variant="secondary" icon={Copy} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
      </div>
      <CheckboxField label="I have saved these codes" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
      <Button disabled={!saved} onClick={onDone}>Done</Button>
    </div>
  );
}

function Enabled({ status, onNewCodes }) {
  const [action, setAction] = useState(null); // 'codes' | 'disable'
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-700">
        <Badge tone="green">On</Badge> Since {formatDate(status.enabledAt)}. {status.recoveryCodesLeft} recovery code(s) left.
      </p>
      {status.recoveryCodesLeft <= 3 && <Alert tone="warning">You are running out of recovery codes. Make new ones.</Alert>}
      {!action && (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setAction('codes')}>Make new recovery codes</Button>
          <Button variant="secondary" onClick={() => setAction('disable')}>Turn off</Button>
        </div>
      )}
      {action && <Confirm action={action} onCancel={() => setAction(null)} onNewCodes={(c) => { setAction(null); onNewCodes(c); }} />}
    </div>
  );
}

function Confirm({ action, onCancel, onNewCodes }) {
  const { reloadAccount } = useAuth();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [factor, setFactor] = useState('');
  const run = useMutation({
    mutationFn: () => {
      const body = { password, ...(useRecovery ? { recoveryCode: factor.trim() } : { code: factor.replace(/\s/g, '') }) };
      return action === 'disable' ? mfaApi.disable(body) : mfaApi.recoveryCodes(body);
    },
    onSuccess: async (data) => {
      queryClient.invalidateQueries({ queryKey: ['mfa-status'] });
      if (action === 'codes') onNewCodes(data.recoveryCodes);
      else {
        await reloadAccount();
        onCancel();
      }
    },
  });
  const fieldErrors = run.isError ? apiFieldErrors(run.error) : {};
  return (
    <form className="space-y-3 rounded-md border border-slate-200 p-4" noValidate onSubmit={(e) => { e.preventDefault(); run.mutate(); }}>
      <p className="text-sm font-medium">{action === 'disable' ? 'Turn off two-factor sign-in' : 'Make new recovery codes (the old ones stop working)'}</p>
      <TextField label="Your password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} />
      {useRecovery ? (
        <TextField key="r" label="Recovery code" autoComplete="off" required value={factor} onChange={(e) => setFactor(e.target.value)} error={fieldErrors.recoveryCode} />
      ) : (
        <TextField key="c" label="6-digit code from your app" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required value={factor} onChange={(e) => setFactor(e.target.value)} error={fieldErrors.code} />
      )}
      <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => { setUseRecovery(!useRecovery); setFactor(''); }}>
        {useRecovery ? 'Use a code from the app instead' : 'Use a recovery code instead'}
      </button>
      {run.isError && !Object.keys(fieldErrors).length && <Alert tone="error">{apiErrorMessage(run.error)}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant={action === 'disable' ? 'danger' : 'primary'} loading={run.isPending} disabled={!password || !factor}>{action === 'disable' ? 'Turn off' : 'Make new codes'}</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
