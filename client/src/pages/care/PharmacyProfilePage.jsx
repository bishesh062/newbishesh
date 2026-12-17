import { useState } from 'react';
import { useParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ShieldCheck, ShoppingBag, Truck } from 'lucide-react';
import { Alert, Badge, Button, Card, CheckboxField, DataTable, DemoBadge, EmptyState, ErrorState, LoadingBlock, Pagination, TextField, VerifiedBadge } from '../../components/ui/index.js';
import { ContactLines, ListedPrice, LocationBlock, OpeningHours, StockLevelBadge } from '../../components/care/DirectoryParts.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { pharmaciesApi } from '../../services/pharmacy.js';
import { formatDate, formatRelative } from '../../utils/format.js';

function PharmacyStock({ pharmacy, canOrder }) {
  const [q, setQ] = useState('');
  const [otc, setOtc] = useState(false);
  const [page, setPage] = useState(1);
  const debounced = useDebounce(q);
  const query = useQuery({
    queryKey: ['pharmacy-stock', pharmacy.id, debounced, otc, page],
    queryFn: () => pharmaciesApi.stock(pharmacy.id, { q: debounced, otc, page }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card title="Medicines in stock" description="As listed by the pharmacy. Stock and prices can change, and a price is confirmed only when the pharmacy quotes it for your order. Call to confirm before travelling.">
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField label="Search this pharmacy" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <CheckboxField label="No prescription needed" checked={otc} onChange={(e) => { setOtc(e.target.checked); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <DataTable
          caption="Medicines in stock"
          rows={query.data.items}
          rowKey={(r) => r.itemId}
          empty={<EmptyState title="Nothing found" description="The pharmacy may still stock it — call to ask." />}
          columns={[
            { key: 'name', header: 'Medicine', render: (r) => (<><p className="font-medium">{r.medicineName}</p>{r.brandName && <p className="text-xs text-slate-600">{r.brandName}{r.packSize ? ` · ${r.packSize}` : ''}</p>}</>) },
            { key: 'rx', header: 'Prescription', render: (r) => (r.requiresPrescription ? <Badge tone="amber">Needed</Badge> : <Badge>Not needed</Badge>) },
            { key: 'price', header: 'Listed price', render: (r) => <ListedPrice item={r} /> },
            { key: 'stock', header: 'Stock', render: (r) => (<><StockLevelBadge level={r.stockLevel} /><p className={r.stale ? 'mt-1 text-xs text-amber-700' : 'mt-1 text-xs text-slate-500'}>Updated {formatRelative(r.lastUpdatedAt)}</p></>) },
            ...(canOrder ? [{ key: 'order', header: <span className="sr-only">Order</span>, render: (r) => (!r.requiresPrescription && !r.controlled ? <Button size="sm" variant="secondary" to={`/patient/orders/new?pharmacy=${pharmacy.id}&item=${r.itemId}`}>Order</Button> : null) }] : []),
          ]}
        />
      )}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </Card>
  );
}

export default function PharmacyProfilePage() {
  const { id } = useParams();
  const { hasRole } = useAuth();
  const query = useQuery({ queryKey: ['pharmacy', id], queryFn: () => pharmaciesApi.get(id) });
  const p = query.data;
  useDocumentTitle(p?.name ?? 'Pharmacy');

  if (query.isPending) return <div className="container-page py-8"><LoadingBlock /></div>;
  if (query.isError) return <div className="container-page py-8"><ErrorState error={query.error} onRetry={query.refetch} title="Pharmacy not found" /></div>;
  const d = p.details ?? {};
  const canOrder = hasRole('patient') && !d.licenseExpired;

  return (
    <div className="container-page space-y-6 py-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-4">
          {p.logoUrl && <img src={p.logoUrl} alt="" className="h-16 w-16 rounded-lg object-cover" />}
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{p.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <VerifiedBadge demo={p.isDemoData} />
              {d.homeDelivery && <Badge tone="brand" icon={Truck}>Home delivery</Badge>}
              <DemoBadge show={p.isDemoData} />
            </div>
          </div>
        </div>
        {canOrder && <Button icon={ShoppingBag} to={`/patient/orders/new?pharmacy=${p.id}`}>Order from this pharmacy</Button>}
        {!hasRole('patient') && !d.licenseExpired && <p className="text-sm text-slate-600">Sign in as a patient to order.</p>}
      </header>

      {p.isDemoData && <Alert tone="warning" title="Demonstration data">This pharmacy is sample data for testing the platform. It is not a real, verified business.</Alert>}
      {d.licenseExpired && <Alert tone="warning" title="Licence date passed">The licence expiry date on record has passed, so this pharmacy cannot take orders through the platform until it is renewed.</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {p.description && <Card title="About"><p className="whitespace-pre-line text-sm text-slate-700">{p.description}</p></Card>}
          <PharmacyStock pharmacy={p} canOrder={canOrder} />
        </div>
        <div className="space-y-6">
          <Card title="Licence">
            {p.isDemoData ? <p className="mb-1.5 text-sm text-purple-800">Demonstration data: this licence has not been checked.</p> : <p className="mb-1.5 flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" /><span>Checked by our team</span></p>}
            <dl className="space-y-1.5 text-sm">
              {d.licenseNumber && <div><dt className="inline text-slate-600">Licence no.: </dt><dd className="inline font-medium">{d.licenseNumber}</dd></div>}
              {d.licenseAuthority && <div><dt className="inline text-slate-600">Issued by: </dt><dd className="inline">{d.licenseAuthority}</dd></div>}
              {d.licenseExpiresOn && <div><dt className="inline text-slate-600">Valid until: </dt><dd className="inline">{formatDate(d.licenseExpiresOn)}</dd></div>}
              {d.responsiblePharmacist?.name && <div><dt className="inline text-slate-600">Pharmacist in charge: </dt><dd className="inline">{d.responsiblePharmacist.name}{d.responsiblePharmacist.registrationNumber ? ` (reg. ${d.responsiblePharmacist.registrationNumber})` : ''}</dd></div>}
            </dl>
          </Card>
          <Card title="Contact"><ContactLines contact={p.contact} /></Card>
          <Card title="Location"><LocationBlock name={p.name} address={p.address} location={p.location} /></Card>
          <Card title="Opening hours"><OpeningHours is24x7={p.is24x7} hours={p.operatingHours} /></Card>
        </div>
      </div>
    </div>
  );
}
