import { useState } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { DataTable, DemoBadge, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, StatusBadge, TextField } from '../../components/ui/index.js';
import { adminApi, cleanParams } from '../../services/admin.js';
import { formatDate, titleCase } from '../../utils/format.js';

const TYPE_OPTIONS = [{ value: '', label: 'All types' }, { value: 'hospital', label: 'Hospitals' }, { value: 'pharmacy', label: 'Pharmacies' }];
const STATUS_OPTIONS = [{ value: '', label: 'All statuses' }, ...['draft', 'pending', 'verified', 'rejected', 'suspended'].map((s) => ({ value: s, label: titleCase(s) }))];

export default function AdminOrganizationsPage() {
  useDocumentTitle('Organizations');
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const debouncedQ = useDebounce(q);
  const query = useQuery({
    queryKey: ['admin-orgs', debouncedQ, type, status, page],
    queryFn: () => adminApi.organizations(cleanParams({ q: debouncedQ, type, status, page })),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="Organizations" description="All hospitals and pharmacies. Open one to review documents or change its verification status." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextField label="Search name or registration no." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <SelectField label="Type" options={TYPE_OPTIONS} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} />
        <SelectField label="Status" options={STATUS_OPTIONS} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <DataTable
            caption="Organizations"
            rows={query.data.items}
            onRowClick={(o) => navigate(`/admin/verifications/organization/${o.id}`)}
            rowLabel={(o) => o.name}
            columns={[
              { key: 'name', header: 'Name', render: (o) => <div><p className="font-medium text-brand-800">{o.name} <DemoBadge show={o.isDemoData} /></p><p className="text-xs text-slate-500">Reg. {o.registrationNumber}</p></div> },
              { key: 'type', header: 'Type', render: (o) => titleCase(o.type) },
              { key: 'district', header: 'District', render: (o) => o.address?.district ?? '—' },
              { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.verificationStatus} /> },
              { key: 'created', header: 'Created', render: (o) => formatDate(o.createdAt) },
            ]}
          />
        ) : (
          <EmptyState icon={Building2} title="No organizations match" />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
