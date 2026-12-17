import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2, Stethoscope } from 'lucide-react';
import { Card, DemoBadge, EmptyState, ErrorState, LoadingBlock, Pagination, SelectField, TextField, VerifiedBadge } from '../../components/ui/index.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { doctorsApi } from '../../services/doctors.js';
import { formatNPR } from '../../utils/format.js';
import { Link } from 'react-router';

export function DoctorCard({ d }) {
  return (
    <Link to={`/doctors/${d.id}`} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-300 hover:shadow">
      <div className="flex gap-4">
        {d.photoUrl ? (
          <img src={d.photoUrl} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Stethoscope className="h-7 w-7" aria-hidden="true" /></span>
        )}
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">{d.title ? `${d.title} ` : ''}{d.displayName}</p>
          <p className="text-sm text-slate-600">{d.specialization}{d.experienceYears ? ` · ${d.experienceYears} yrs experience` : ''}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {d.verified && <VerifiedBadge demo={d.isDemoData} />}
            <DemoBadge show={d.isDemoData} />
          </div>
          {d.affiliations?.length > 0 && (
            <p className="mt-2 flex items-center gap-1 text-xs text-slate-600"><Building2 className="h-3.5 w-3.5" aria-hidden="true" />{d.affiliations.map((a) => a.organization.name).join(', ')}</p>
          )}
          <p className="mt-1 text-sm">
            {d.consultationFee != null ? <span className="font-medium">{formatNPR(d.consultationFee)}</span> : <span className="text-slate-500">Fee not listed</span>}
            {d.practiceAddress?.district && <span className="text-slate-500"> · {d.practiceAddress.district}</span>}
            {d.consultationModes?.includes('online') && <span className="text-slate-500"> · Online consultations</span>}
          </p>
        </div>
      </div>
    </Link>
  );
}

export default function DoctorDirectoryPage() {
  useDocumentTitle('Find a doctor');
  const { data: meta } = useMeta();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const specialization = params.get('specialization') ?? '';
  const district = params.get('district') ?? '';
  const mode = params.get('mode') ?? '';
  const page = Number(params.get('page') ?? 1);
  const debouncedQ = useDebounce(q);
  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const query = useQuery({
    queryKey: ['doctor-directory', debouncedQ, specialization, district, mode, page],
    queryFn: () => doctorsApi.search(Object.fromEntries(Object.entries({ q: debouncedQ, specialization, district, mode, page }).filter(([, v]) => v))),
    placeholderData: keepPreviousData,
  });
  const districts = Object.values(meta?.provinces ?? {}).flat().sort();

  return (
    <div className="container-page py-8">
      <h1 className="text-3xl font-bold tracking-tight">Find a doctor</h1>
      <p className="mt-1 text-slate-600">Only doctors whose registration has been checked by our team are listed.</p>
      <Card className="mt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField label="Name, specialty or NMC no." value={q} onChange={(e) => set('q', e.target.value)} />
          <SelectField label="Specialization" options={meta?.specializations ?? []} placeholder="Any" value={specialization} onChange={(e) => set('specialization', e.target.value)} />
          <SelectField label="District" options={districts} placeholder="Any" value={district} onChange={(e) => set('district', e.target.value)} />
          <SelectField label="Consultation" options={[{ value: 'in_person', label: 'In person' }, { value: 'online', label: 'Online' }]} placeholder="Any" value={mode} onChange={(e) => set('mode', e.target.value)} />
        </div>
      </Card>
      <div className="mt-6">
        {query.isPending && <LoadingBlock />}
        {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
        {query.data &&
          (query.data.items.length ? (
            <div className="grid gap-4 md:grid-cols-2">{query.data.items.map((d) => <DoctorCard key={d.id} d={d} />)}</div>
          ) : (
            <EmptyState icon={Stethoscope} title="No doctors match your search" description="Try removing a filter. New doctors appear here once their registration is verified." />
          ))}
        <Pagination meta={query.data?.meta} onPageChange={(p) => set('page', String(p))} />
      </div>
    </div>
  );
}
