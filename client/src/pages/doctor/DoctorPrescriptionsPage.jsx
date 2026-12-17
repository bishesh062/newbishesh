import { useState } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, StatusBadge } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { prescriptionsApi } from '../../services/care.js';
import { formatDate } from '../../utils/format.js';

export default function DoctorPrescriptionsPage() {
  useDocumentTitle('Prescriptions');
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['issued-prescriptions', page], queryFn: () => prescriptionsApi.issued({ page }), placeholderData: keepPreviousData });
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Prescriptions you issued" description="Write prescriptions from an appointment. Amending creates a new version; earlier versions stay in the history." />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <DataTable
            caption="Prescriptions issued"
            rows={query.data.items}
            onRowClick={(p) => navigate(`/doctor/prescriptions/${p.id}`)}
            rowLabel={(p) => `prescription ${p.referenceCode}`}
            columns={[
              { key: 'ref', header: 'Reference', render: (p) => <span className="font-mono text-xs">{p.referenceCode} v{p.version}</span> },
              { key: 'patient', header: 'Patient', render: (p) => p.patient.name },
              { key: 'items', header: 'Medicines', render: (p) => p.items.map((i) => i.name).join(', ') },
              { key: 'issued', header: 'Issued', render: (p) => formatDate(p.issuedAt) },
              { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
            ]}
          />
        ) : (
          <EmptyState icon={ClipboardList} title="No prescriptions yet" />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
