/**
 * Browser push notifications: asks permission only when the user clicks, registers the service
 * worker, subscribes with the server's VAPID public key and stores the subscription.
 */
import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Button, Alert } from '../ui/index.js';
import { useMeta } from '../../hooks/useMeta.js';
import { api, apiErrorMessage } from '../../services/api.js';

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function PushNotificationsToggle() {
  const { data: meta } = useMeta();
  const [state, setState] = useState(() => (!supported ? 'unsupported' : Notification.permission === 'denied' ? 'denied' : 'checking'));
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supported || Notification.permission === 'denied') return;
    navigator.serviceWorker
      .getRegistration('/sw.js')
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setState(sub ? 'on' : 'off'))
      .catch(() => setState('off'));
  }, []);

  if (!meta) return null;
  if (!meta.features.push) {
    return <p className="text-sm text-slate-600"><BellRing className="mr-1 inline h-4 w-4" aria-hidden="true" />Browser push notifications are not configured on this server.</p>;
  }
  if (state === 'unsupported') return <p className="text-sm text-slate-600">This browser does not support push notifications.</p>;
  if (state === 'denied') return <p className="text-sm text-slate-600">Notifications are blocked for this site in your browser settings.</p>;

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(meta.features.vapidPublicKey) });
      await api.post('/notifications/push-subscriptions', sub.toJSON());
      setState('on');
      setMessage({ tone: 'success', text: 'Push notifications enabled on this browser.' });
    } catch (err) {
      setMessage({ tone: 'error', text: apiErrorMessage(err, err.message) });
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await api.delete('/notifications/push-subscriptions', { data: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setState('off');
    } catch (err) {
      setMessage({ tone: 'error', text: apiErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setMessage(null);
    try {
      await api.post('/notifications/push-subscriptions/test');
      setMessage({ tone: 'info', text: 'Test notification sent. It may take a few seconds to appear.' });
    } catch (err) {
      setMessage({ tone: 'error', text: apiErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <BellRing className="h-4 w-4 text-slate-500" aria-hidden="true" />
        <span className="text-sm font-medium">Browser push notifications: {state === 'on' ? 'on for this browser' : 'off'}</span>
        {state === 'on' ? (
          <>
            <Button type="button" size="sm" variant="secondary" onClick={disable} loading={busy}>Turn off</Button>
            <Button type="button" size="sm" variant="ghost" onClick={test}>Send test</Button>
          </>
        ) : (
          <Button type="button" size="sm" variant="secondary" onClick={enable} loading={busy}>Turn on</Button>
        )}
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </div>
  );
}
