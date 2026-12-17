import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, StatusBadge, Tabs } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { prescriptionsApi } from '../../services/care.js';
import { formatDate } from '../../utils/format.js';
import { useNavigate } from 'react-router';

export default function PatientPrescriptionsPage() {
  useDocumentTitle('Prescriptions');
  const navigate = useNavigate();
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['my-prescriptions', status, page], queryFn: () => prescriptionsApi.mine({ status, page }), placeholderData: keepPreviousData });
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Prescriptions" description="Prescriptions written for you by verified doctors on this platform." />
      <Tabs tabs={[{ key: 'active', label: 'Current' }, { key: 'all', label: 'All' }]} value={status} onChange={(s) => { setStatus(s); setPage(1); }} label="Filter prescriptions" />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <DataTable
            caption="Prescriptions"
            rows={query.data.items}
            onRowClick={(p) => navigate(`/patient/prescriptions/${p.id}`)}
            rowLabel={(p) => `prescription ${p.referenceCode}`}
            columns={[
              { key: 'ref', header: 'Reference', render: (p) => <span className="font-mono text-xs">{p.referenceCode} v{p.version}</span> },
              { key: 'items', header: 'Medicines', render: (p) => p.items.map((i) => i.name).join(', ') },
              { key: 'doctor', header: 'Doctor', render: (p) => p.doctor.displayName },
              { key: 'issued', header: 'Issued', render: (p) => formatDate(p.issuedAt) },
              { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
            ]}
          />
        ) : (
          <EmptyState icon={ClipboardList} title="No prescriptions" description="Prescriptions appear here after a doctor issues them following an appointment." />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
