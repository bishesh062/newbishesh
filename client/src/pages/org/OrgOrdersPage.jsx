import { useState } from 'react';
import { useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, TextField } from '../../components/ui/index.js';
import { OrderStatusBadge } from '../../components/care/DirectoryParts.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { ORDER_STATUS, orgOrdersApi } from '../../services/pharmacy.js';
import { formatDateTime, formatNPR } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

export default function OrgOrdersPage() {
  useDocumentTitle('Orders');
  const { orgId } = useOrganization();
  const navigate = useNavigate();
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounce(q);
  const query = useQuery({
    queryKey: ['org-orders', orgId, status, debounced, page],
    queryFn: () => orgOrdersApi.list(orgId, { status, q: debounced, page }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Orders" description="Requests from patients. Quote from your inventory; the patient confirms before you prepare anything. Only pharmacists can hand over (dispense) an order." />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={[{ value: 'open', label: 'All open orders' }, ...Object.entries(ORDER_STATUS).map(([value, s]) => ({ value, label: s.label })), { value: '', label: 'Everything' }]} />
        <TextField label="Order reference" placeholder="ORD-…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <DataTable
          caption="Orders"
          rows={query.data.items}
          onRowClick={(o) => navigate(`/org/${orgId}/orders/${o.id}`)}
          rowLabel={(o) => `order ${o.referenceCode}`}
          empty={<EmptyState icon={Inbox} title="No orders here" description="New requests appear here and staff with order access are notified." />}
          columns={[
            { key: 'ref', header: 'Reference', render: (o) => <span className="font-mono text-xs">{o.referenceCode}</span> },
            { key: 'patient', header: 'Patient', render: (o) => o.patient.name ?? '—' },
            { key: 'what', header: 'Request', render: (o) => [o.prescriptionId && 'Prescription', o.requestedItems.length && `${o.requestedItems.length} item(s)`].filter(Boolean).join(' + ') },
            { key: 'how', header: 'Collection', render: (o) => (o.fulfilment === 'delivery' ? 'Delivery' : 'Pickup') },
            { key: 'when', header: 'Received', render: (o) => formatDateTime(o.createdAt) },
            { key: 'total', header: 'Total', render: (o) => (o.total != null ? formatNPR(o.total) : '—') },
            { key: 'status', header: 'Status', render: (o) => <OrderStatusBadge status={o.status} /> },
          ]}
        />
      )}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
