import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, StatusBadge } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { orgApi } from '../../services/organizations.js';
import { formatDateTime } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

export function AuditTable({ items }) {
  return (
    <DataTable
      caption="Audit log"
      rows={items}
      columns={[
        { key: 'when', header: 'When', render: (e) => <span className="whitespace-nowrap">{formatDateTime(e.createdAt)}</span> },
        { key: 'actor', header: 'Who', render: (e) => (e.actor ? <span>{e.actor.name}<span className="block text-xs text-slate-500">{e.actor.email}</span></span> : 'System') },
        { key: 'action', header: 'Action', render: (e) => <code className="text-xs">{e.action}</code> },
        { key: 'resource', header: 'Resource', render: (e) => <span className="text-xs text-slate-600">{e.resourceType}{e.resourceId ? ` · ${e.resourceId.slice(-8)}` : ''}</span> },
        { key: 'outcome', header: 'Outcome', render: (e) => <StatusBadge status={e.outcome === 'denied' ? 'rejected' : 'completed'} label={e.outcome} /> },
      ]}
    />
  );
}

export default function OrgAuditPage() {
  useDocumentTitle('Audit log');
  const { orgId } = useOrganization();
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['org-audit', orgId, page], queryFn: () => orgApi.auditLogs(orgId, page), placeholderData: keepPreviousData });
  return (
    <div>
      <PageHeader title="Audit log" description="Sensitive actions taken in this organization, newest first. Entries cannot be edited or deleted." />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (query.data.items.length ? <AuditTable items={query.data.items} /> : <EmptyState title="No activity recorded yet" />)}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
