import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, LocateFixed, Store, Truck, X } from 'lucide-react';
import { Alert, Badge, Button, Card, DataTable, DemoBadge, EmptyState, ErrorState, LoadingBlock } from '../../components/ui/index.js';
import { ListedPrice, ResultsMap, StockLevelBadge } from '../../components/care/DirectoryParts.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useGeolocation } from '../../hooks/useGeolocation.js';
import { medicinesApi } from '../../services/pharmacy.js';
import { formatDate, formatDistance, formatNPR, formatRelative, titleCase } from '../../utils/format.js';
import { MedicineBadges } from './MedicineSearchPage.jsx';

function Availability({ medicine }) {
  const { hasRole } = useAuth();
  const geo = useGeolocation();
  const params = geo.position ? { lat: geo.position.lat, lng: geo.position.lng, radiusKm: 30 } : {};
  const query = useQuery({ queryKey: ['medicine-availability', medicine.id, params], queryFn: () => medicinesApi.availability(medicine.id, params) });
  const canOrder = hasRole('patient');
  const pharmacies = (query.data?.items ?? []).map((i) => ({ id: i.pharmacy.id, type: 'pharmacy', name: i.pharmacy.name, location: i.pharmacy.location })).filter((p, idx, arr) => arr.findIndex((x) => x.id === p.id) === idx);

  return (
    <Card
      title="Where it is reported in stock"
      description="Stock and prices are listed by each verified pharmacy and can change at any time. A price is confirmed only when a pharmacy quotes it for your order. Call the pharmacy before you travel."
      actions={geo.position ? <Button size="sm" variant="secondary" icon={X} onClick={geo.clear}>Sort by price</Button> : <Button size="sm" variant="secondary" icon={LocateFixed} loading={geo.locating} onClick={geo.locate}>Nearest first</Button>}
    >
      {geo.error && <Alert tone="warning" className="mb-3">{geo.error}</Alert>}
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <div className="space-y-4">
          {query.data.items.length > 0 && (
            <p className="text-sm text-slate-700">
              {query.data.summary.pharmacies} {query.data.summary.pharmacies === 1 ? 'pharmacy reports' : 'pharmacies report'} this medicine in stock
              {query.data.summary.lowestPrice != null && <> · listed at {query.data.summary.lowestPrice === query.data.summary.highestPrice ? formatNPR(query.data.summary.lowestPrice) : `${formatNPR(query.data.summary.lowestPrice)} – ${formatNPR(query.data.summary.highestPrice)}`} per unit</>}
              {' · '}{query.data.summary.sortedBy === 'distance' ? 'nearest first' : 'cheapest first'}
            </p>
          )}
          {geo.position && <ResultsMap items={pharmacies} position={geo.position} label="Map of pharmacies with this medicine" />}
          <DataTable
            caption="Pharmacies with this medicine in stock"
            rows={query.data.items}
            rowKey={(r) => r.itemId}
            empty={<EmptyState icon={Store} title={geo.position ? 'No pharmacy within 30 km reports it in stock' : 'No pharmacy reports it in stock yet'} description="Pharmacies that do not use this platform may still have it." />}
            columns={[
              {
                key: 'pharmacy',
                header: 'Pharmacy',
                render: (r) => (
                  <>
                    <Link className="font-medium text-brand-700 hover:underline" to={`/pharmacies/${r.pharmacy.id}`}>{r.pharmacy.name}</Link>
                    <p className="text-xs text-slate-600">{[r.pharmacy.municipality, r.pharmacy.district].filter(Boolean).join(', ')}{r.distanceMeters != null ? ` · ${formatDistance(r.distanceMeters)}` : ''}</p>
                    <div className="mt-1 flex gap-1">{r.pharmacy.homeDelivery && <Badge tone="brand" icon={Truck}>Delivery</Badge>}{r.pharmacy.is24x7 && <Badge tone="blue">24 hours</Badge>}<DemoBadge show={r.isDemoData} /></div>
                  </>
                ),
              },
              { key: 'brand', header: 'Brand / pack', render: (r) => [r.brandName, r.packSize].filter(Boolean).join(' · ') || '—' },
              { key: 'price', header: 'Listed price', render: (r) => <ListedPrice item={r} /> },
              { key: 'stock', header: 'Stock', render: (r) => (<><StockLevelBadge level={r.stockLevel} /><p className={r.stale ? 'mt-1 text-xs text-amber-700' : 'mt-1 text-xs text-slate-500'}>{r.stale ? 'Not updated for over a week' : `Updated ${formatRelative(r.lastUpdatedAt)}`}</p></>) },
              ...(canOrder && !medicine.controlled
                ? [{ key: 'order', header: <span className="sr-only">Order</span>, render: (r) => <Button size="sm" variant="secondary" to={medicine.requiresPrescription ? `/patient/orders/new?pharmacy=${r.pharmacy.id}` : `/patient/orders/new?pharmacy=${r.pharmacy.id}&item=${r.itemId}`}>Order</Button> }]
                : []),
            ]}
          />
        </div>
      )}
    </Card>
  );
}

export default function MedicineDetailPage() {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['medicine', id], queryFn: () => medicinesApi.get(id) });
  const m = query.data;
  useDocumentTitle(m?.name ?? 'Medicine');
  if (query.isPending) return <div className="container-page py-8"><LoadingBlock /></div>;
  if (query.isError) return <div className="container-page py-8"><ErrorState error={query.error} onRetry={query.refetch} title="Medicine not found" /></div>;

  return (
    <div className="container-page space-y-6 py-8">
      <header>
        <p className="text-sm text-slate-500"><Link className="hover:underline" to="/medicines">Medicines</Link> /</p>
        <h1 className="text-3xl font-bold tracking-tight">{m.name}</h1>
        <div className="mt-2"><MedicineBadges m={m} /></div>
      </header>
      {m.isDemoData && <Alert tone="warning" title="Demonstration data">This entry is sample data for testing the platform.</Alert>}
      {m.controlled && <Alert tone="warning" title="Controlled medicine">This medicine is controlled. It cannot be ordered through the platform: it is supplied only in person at a pharmacy, against an original prescription.</Alert>}
      {!m.controlled && m.requiresPrescription && <Alert tone="info">You need a valid prescription for this medicine. If a doctor prescribed it to you on this platform, you can attach that prescription to an order.</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2"><Availability medicine={m} /></div>
        <Card title="Details">
          <dl className="space-y-2 text-sm">
            <div><dt className="text-slate-600">Generic name</dt><dd className="font-medium">{m.genericName}</dd></div>
            {m.strength && <div><dt className="text-slate-600">Strength</dt><dd>{m.strength}</dd></div>}
            <div><dt className="text-slate-600">Form</dt><dd>{titleCase(m.form)}{m.route ? ` · ${titleCase(m.route)} use` : ''}</dd></div>
            {m.category && <div><dt className="text-slate-600">Category</dt><dd>{m.category}</dd></div>}
            {m.brandNames.length > 0 && <div><dt className="text-slate-600">Brand names</dt><dd>{m.brandNames.join(', ')}</dd></div>}
          </dl>
          {m.description && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{m.description}</p>}
          <div className="mt-4 border-t border-slate-100 pt-3">
            <h3 className="text-sm font-semibold">Sources</h3>
            <ul className="mt-1 space-y-1 text-sm">
              {m.sources.map((s) => (
                <li key={`${s.name}-${s.url}`}>
                  {s.url ? <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.name}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a> : s.name}
                  {s.publishedOrReviewedAt && <span className="text-slate-500"> · {formatDate(s.publishedOrReviewedAt)}</span>}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}
