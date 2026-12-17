import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, TextField } from '../../components/ui/index.js';
import { adminApi, cleanParams } from '../../services/admin.js';
import { AuditTable } from '../org/OrgAuditPage.jsx';

export default function AdminAuditPage() {
  useDocumentTitle('Audit log');
  const [action, setAction] = useState('');
  const [resourceType, setResourceType] = useState('');
  const [page, setPage] = useState(1);
  const debouncedAction = useDebounce(action);
  const debouncedType = useDebounce(resourceType);
  const query = useQuery({
    queryKey: ['admin-audit', debouncedAction, debouncedType, page],
    queryFn: () => adminApi.auditLogs(cleanParams({ action: debouncedAction, resourceType: debouncedType, page })),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="Audit log" description="Platform-wide record of sensitive actions, newest first. Entries cannot be edited or deleted." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <TextField label="Action starts with" placeholder="e.g. admin. or auth.login" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} />
        <TextField label="Resource type" placeholder="e.g. practitioner, organization, file" value={resourceType} onChange={(e) => { setResourceType(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (query.data.items.length ? <AuditTable items={query.data.items} /> : <EmptyState title="No entries match" />)}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
