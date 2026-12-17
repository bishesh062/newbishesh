/**
 * Public directory of verified hospitals (/hospitals) or pharmacies (/pharmacies).
 * "Near me" asks for the browser location only when the button is pressed.
 */
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2, LocateFixed, Pill, X } from 'lucide-react';
import { Alert, Button, Card, CheckboxField, EmptyState, ErrorState, LoadingBlock, Pagination, SelectField, TextField } from '../../components/ui/index.js';
import { OrganizationCard, ResultsMap } from '../../components/care/DirectoryParts.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useGeolocation } from '../../hooks/useGeolocation.js';
import { useMeta } from '../../hooks/useMeta.js';
import { hospitalsApi, pharmaciesApi } from '../../services/pharmacy.js';

const CONFIG = {
  hospital: {
    title: 'Find a hospital',
    intro: 'Hospitals whose registration has been checked by our team. Emergency details are provided by each hospital — in an emergency, use the Emergency page.',
    api: hospitalsApi,
    icon: Building2,
    searchLabel: 'Name or place',
    empty: 'No hospitals match your search',
  },
  pharmacy: {
    title: 'Find a pharmacy',
    intro: 'Pharmacies whose licence has been checked by our team. Stock and prices are reported by each pharmacy.',
    api: pharmaciesApi,
    icon: Pill,
    searchLabel: 'Name or place',
    empty: 'No pharmacies match your search',
  },
};

function OrganizationDirectoryPage({ type }) {
  const cfg = CONFIG[type];
  useDocumentTitle(cfg.title);
  const { data: meta } = useMeta();
  const geo = useGeolocation();
  const [params, setParams] = useSearchParams();
  const read = (k) => params.get(k) ?? '';
  const q = read('q');
  const district = read('district');
  const service = read('service');
  const emergency = read('emergency') === 'true';
  const homeDelivery = read('homeDelivery') === 'true';
  const open24x7 = read('open24x7') === 'true';
  const page = Number(read('page') || 1);
  const debouncedQ = useDebounce(q);
  const debouncedService = useDebounce(service);
  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, String(value));
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const filters = {
    q: debouncedQ,
    district: geo.position ? '' : district,
    open24x7,
    page,
    ...(type === 'hospital' ? { service: debouncedService, emergency } : { homeDelivery }),
    ...(geo.position ? { lat: geo.position.lat, lng: geo.position.lng, radiusKm: 30 } : {}),
  };
  const query = useQuery({
    queryKey: ['directory', type, filters],
    queryFn: () => cfg.api.search(filters),
    placeholderData: keepPreviousData,
  });
  const districts = Object.values(meta?.provinces ?? {}).flat().sort();
  const Icon = cfg.icon;

  return (
    <div className="container-page py-8">
      <h1 className="text-3xl font-bold tracking-tight">{cfg.title}</h1>
      <p className="mt-1 max-w-3xl text-slate-600">{cfg.intro}</p>

      <Card className="mt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField label={cfg.searchLabel} value={q} onChange={(e) => set('q', e.target.value)} />
          <SelectField label="District" options={districts} placeholder="Any" value={district} disabled={Boolean(geo.position)} hint={geo.position ? 'Showing places near you' : undefined} onChange={(e) => set('district', e.target.value)} />
          {type === 'hospital' && <TextField label="Service or department" placeholder="e.g. Dialysis, X-ray" value={service} onChange={(e) => set('service', e.target.value)} />}
          <div className="flex flex-col justify-end gap-2">
            {type === 'hospital' ? (
              <CheckboxField label="Emergency service" checked={emergency} onChange={(e) => set('emergency', e.target.checked && 'true')} />
            ) : (
              <CheckboxField label="Home delivery" checked={homeDelivery} onChange={(e) => set('homeDelivery', e.target.checked && 'true')} />
            )}
            <CheckboxField label="Open 24 hours" checked={open24x7} onChange={(e) => set('open24x7', e.target.checked && 'true')} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {geo.position ? (
            <Button variant="secondary" size="sm" icon={X} onClick={geo.clear}>Stop using my location</Button>
          ) : (
            <Button variant="secondary" size="sm" icon={LocateFixed} loading={geo.locating} onClick={geo.locate}>Near me</Button>
          )}
          {geo.position && <span className="text-sm text-slate-600">Nearest first, within 30 km. Places without a map location are not shown.</span>}
        </div>
        {geo.error && <Alert tone="warning" className="mt-3">{geo.error}</Alert>}
      </Card>

      <div className="mt-6 space-y-4">
        {query.isPending && <LoadingBlock />}
        {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
        {query.data && query.data.items.length > 0 && (
          <>
            <ResultsMap items={query.data.items} position={geo.position} label={`Map of ${type === 'hospital' ? 'hospitals' : 'pharmacies'} in the results`} />
            <div className="grid gap-4 md:grid-cols-2">{query.data.items.map((o) => <OrganizationCard key={o.id} org={o} />)}</div>
          </>
        )}
        {query.data && !query.data.items.length && (
          <EmptyState icon={Icon} title={cfg.empty} description="Try removing a filter. New places appear here once our team has verified them." />
        )}
        <Pagination meta={query.data?.meta} onPageChange={(p) => set('page', p)} />
      </div>
    </div>
  );
}

export function HospitalDirectoryPage() {
  return <OrganizationDirectoryPage type="hospital" />;
}

export function PharmacyDirectoryPage() {
  return <OrganizationDirectoryPage type="pharmacy" />;
}
