import { useState } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { DataTable, DemoBadge, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, StatusBadge, Tabs } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { adminApi } from '../../services/admin.js';
import { formatDateTime, titleCase } from '../../utils/format.js';

const TYPE_TABS = [
  { key: 'practitioner', label: 'Doctors' },
  { key: 'hospital', label: 'Hospitals' },
  { key: 'pharmacy', label: 'Pharmacies' },
];
const STATUSES = ['pending', 'verified', 'rejected', 'suspended', 'draft'].map((s) => ({ value: s, label: titleCase(s) }));

export default function AdminVerificationsPage() {
  useDocumentTitle('Verifications');
  const navigate = useNavigate();
  const [type, setType] = useState('practitioner');
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['admin-verifications', type, status, page],
    queryFn: () => adminApi.verifications({ type, status, page }),
    placeholderData: keepPreviousData,
  });
  const kind = type === 'practitioner' ? 'practitioner' : 'organization';

  return (
    <div>
      <PageHeader title="Verifications" description="Oldest submissions first. Open an application to view documents and record a decision." />
      <Tabs tabs={TYPE_TABS} value={type} onChange={(t) => { setType(t); setPage(1); }} label="Application type" />
      <div className="mb-4 max-w-xs">
        <SelectField label="Status" options={STATUSES} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <DataTable
            caption="Verification applications"
            rows={query.data.items}
            onRowClick={(row) => navigate(`/admin/verifications/${kind}/${row.id}`)}
            rowLabel={(row) => `application from ${row.name}`}
            columns={[
              {
                key: 'name',
                header: 'Applicant',
                render: (r) => (
                  <div>
                    <p className="font-medium text-brand-800">{r.name} <DemoBadge show={r.isDemoData} /></p>
                    <p className="text-xs text-slate-500">{r.subtitle}</p>
                  </div>
                ),
              },
              { key: 'email', header: 'Email', render: (r) => r.email ?? '—' },
              { key: 'docs', header: 'Documents', render: (r) => r.documentCount },
              { key: 'submitted', header: 'Submitted', render: (r) => (r.submittedAt ? formatDateTime(r.submittedAt) : '—') },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        ) : (
          <EmptyState icon={ClipboardCheck} title={`No ${status} applications`} />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
