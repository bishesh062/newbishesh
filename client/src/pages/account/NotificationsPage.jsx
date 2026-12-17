import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import clsx from 'clsx';
import { Badge, Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, Tabs } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { notificationsApi } from '../../services/notifications.js';
import { formatDateTime, formatRelative, titleCase } from '../../utils/format.js';

export default function NotificationsPage() {
  useDocumentTitle('Notifications');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['notifications', 'list', filter, page],
    queryFn: () => notificationsApi.list({ page, unreadOnly: filter === 'unread' ? 'true' : undefined }),
    placeholderData: keepPreviousData,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });
  const markRead = useMutation({ mutationFn: notificationsApi.markRead, onSuccess: refresh });
  const markAll = useMutation({ mutationFn: notificationsApi.markAllRead, onSuccess: refresh });

  const open = (n) => {
    if (!n.read) markRead.mutate(n.id);
    if (n.link?.startsWith('/')) navigate(n.link);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        description={<>Choose how you are notified in <Link to="/account" className="text-brand-700 underline">account settings</Link>.</>}
        actions={<Button variant="secondary" size="sm" icon={CheckCheck} loading={markAll.isPending} onClick={() => markAll.mutate()}>Mark all as read</Button>}
      />
      <Tabs tabs={[{ key: 'all', label: 'All' }, { key: 'unread', label: 'Unread' }]} value={filter} onChange={(f) => { setFilter(f); setPage(1); }} label="Filter notifications" />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
            {query.data.items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n)} className={clsx('flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50', !n.read && 'bg-brand-50/40')}>
                  <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-brand-600')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={clsx('text-sm', n.read ? 'text-slate-800' : 'font-semibold text-slate-900')}>{n.title}</span>
                      <Badge>{titleCase(n.category)}</Badge>
                      {!n.read && <span className="sr-only">(unread)</span>}
                    </span>
                    {n.body && <span className="mt-0.5 block text-sm text-slate-600">{n.body}</span>}
                    <time dateTime={n.createdAt} title={formatDateTime(n.createdAt)} className="mt-1 block text-xs text-slate-500">{formatRelative(n.createdAt)}</time>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Bell} title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'} />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
