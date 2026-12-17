import { useState } from 'react';
import { Link } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, ShoppingBag } from 'lucide-react';
import { Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, Tabs } from '../../components/ui/index.js';
import { OrderStatusBadge } from '../../components/care/DirectoryParts.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { ordersApi } from '../../services/pharmacy.js';
import { formatDateTime, formatNPR } from '../../utils/format.js';

export default function PatientOrdersPage() {
  useDocumentTitle('Pharmacy orders');
  const [tab, setTab] = useState('open');
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['my-orders', tab, page], queryFn: () => ordersApi.mine({ status: tab, page }), placeholderData: keepPreviousData });
  return (
    <div>
      <PageHeader
        title="Pharmacy orders"
        description="Ask a verified pharmacy to prepare your medicines. The pharmacy sends a price first; nothing is prepared until you confirm. You pay at the pharmacy."
        actions={<Button icon={Plus} to="/patient/orders/new">New order</Button>}
      />
      <Tabs tabs={[{ key: 'open', label: 'Open' }, { key: 'closed', label: 'Past' }]} value={tab} onChange={(t) => { setTab(t); setPage(1); }} label="Order lists" />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {query.data.items.map((o) => (
              <li key={o.id}>
                <Link to={`/patient/orders/${o.id}`} className="flex flex-col gap-1 p-4 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">{o.pharmacy.name ?? 'Pharmacy'} <span className="font-mono text-xs text-slate-500">{o.referenceCode}</span></p>
                    <p className="text-sm text-slate-600">
                      {o.prescriptionId ? 'With prescription' : `${o.requestedItems.length} item${o.requestedItems.length === 1 ? '' : 's'}`} · {o.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'} · {formatDateTime(o.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {o.total != null && <span className="text-sm font-medium">{formatNPR(o.total)}</span>}
                    <OrderStatusBadge status={o.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={ShoppingBag} title={tab === 'open' ? 'No open orders' : 'No past orders'} description="Find a pharmacy, then send it your prescription or the items you need." action={<Button to="/pharmacies" variant="secondary">Find a pharmacy</Button>} />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
