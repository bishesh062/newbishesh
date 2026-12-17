/**
 * Notices from the administrators (for example planned maintenance), shown at the top of the
 * public pages and the portals. Each one can be dismissed; dismissals are remembered on this
 * device only. The banner never blocks the page: while it loads, or if loading fails, nothing
 * is shown.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Info, Wrench, X } from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../../hooks/useAuth.js';
import { announcementsApi } from '../../services/announcements.js';
import { formatDateTime } from '../../utils/format.js';

export const SEVERITY_STYLE = {
  info: { icon: Info, box: 'border-sky-200 bg-sky-50 text-sky-950', iconClass: 'text-sky-700' },
  maintenance: { icon: Wrench, box: 'border-amber-200 bg-amber-50 text-amber-950', iconClass: 'text-amber-700' },
  important: { icon: AlertTriangle, box: 'border-red-200 bg-red-50 text-red-950', iconClass: 'text-red-700' },
};

const STORAGE_KEY = 'announcements:dismissed';
const MAX_REMEMBERED = 50;

function readDismissed() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function AnnouncementBanner({ className }) {
  const { user } = useAuth();
  const [dismissed, setDismissed] = useState(readDismissed);
  const query = useQuery({
    // Visitors and each signed-in user see different audiences.
    queryKey: ['announcements', user?.id ?? 'visitor'],
    queryFn: announcementsApi.active,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const items = (query.data ?? []).filter((a) => !dismissed.includes(a.id));
  if (!items.length) return null;

  const dismiss = (id) => {
    const next = [id, ...dismissed.filter((d) => d !== id)].slice(0, MAX_REMEMBERED);
    setDismissed(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage can be unavailable (private browsing): the notice stays hidden until reload.
    }
  };

  return (
    <section aria-label="Announcements" className={clsx('space-y-2', className)}>
      {items.map((a) => {
        const style = SEVERITY_STYLE[a.severity] ?? SEVERITY_STYLE.info;
        return (
          <div key={a.id} className={clsx('flex gap-3 rounded-md border p-3 text-sm', style.box)}>
            <style.icon className={clsx('mt-0.5 h-5 w-5 shrink-0', style.iconClass)} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                <span className="sr-only">{a.severityLabel}: </span>
                {a.title}
              </p>
              <p className="whitespace-pre-line leading-relaxed">{a.body}</p>
              <p className="mt-1 text-xs opacity-80">
                {a.severityLabel}
                {a.endsAt ? ` · until ${formatDateTime(a.endsAt)}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dismiss(a.id)}
              className="h-fit rounded p-1 hover:bg-black/5"
              aria-label={`Dismiss announcement: ${a.title}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </section>
  );
}
