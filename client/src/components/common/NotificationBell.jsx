import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../../services/api.js';

/** Unread in-app notification count; polls every minute while the tab is open. */
export function NotificationBell() {
  const { data } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: async () => unwrap(await api.get('/notifications/unread-count')),
    refetchInterval: 60_000,
    retry: false,
  });
  const count = data?.count ?? 0;
  return (
    <Link to="/notifications" className="relative rounded-md p-2 text-slate-700 hover:bg-slate-100" aria-label={`Notifications${count ? `, ${count} unread` : ''}`}>
      <Bell className="h-5 w-5" aria-hidden="true" />
      {count > 0 && (
        <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
