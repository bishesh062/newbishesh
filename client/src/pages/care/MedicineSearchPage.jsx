import { Link, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pill } from 'lucide-react';
import { Alert, Badge, Card, DemoBadge, EmptyState, ErrorState, LoadingBlock, Pagination, SelectField, TextField } from '../../components/ui/index.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { MEDICINE_FORMS, medicinesApi } from '../../services/pharmacy.js';
import { titleCase } from '../../utils/format.js';

export function MedicineBadges({ m }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {m.controlled ? <Badge tone="red">Controlled — pharmacy visit only</Badge> : m.requiresPrescription ? <Badge tone="amber">Prescription needed</Badge> : <Badge>No prescription needed</Badge>}
      <DemoBadge show={m.isDemoData} />
    </div>
  );
}

export default function MedicineSearchPage() {
  useDocumentTitle('Medicines');
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const form = params.get('form') ?? '';
  const prescription = params.get('prescription') ?? '';
  const page = Number(params.get('page') ?? 1);
  const debouncedQ = useDebounce(q);
  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, String(value));
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const query = useQuery({
    queryKey: ['medicines', debouncedQ, form, prescription, page],
    queryFn: () => medicinesApi.search({ q: debouncedQ, form, prescription, page }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="container-page py-8">
      <h1 className="text-3xl font-bold tracking-tight">Medicines</h1>
      <p className="mt-1 max-w-3xl text-slate-600">Look up a medicine and see which verified pharmacies report having it, with their prices.</p>
      <Alert tone="info" className="mt-4">
        This list does not give dosing advice and cannot tell you which medicine to take. Follow the instructions from your doctor or pharmacist, and never start or stop a prescribed medicine on your own.
      </Alert>
      <Card className="mt-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Generic or brand name" value={q} onChange={(e) => set('q', e.target.value)} />
          <SelectField label="Form" placeholder="Any" options={MEDICINE_FORMS.map((f) => ({ value: f, label: titleCase(f) }))} value={form} onChange={(e) => set('form', e.target.value)} />
          <SelectField label="Prescription" placeholder="Any" options={[{ value: 'otc', label: 'Not needed' }, { value: 'rx', label: 'Needed' }]} value={prescription} onChange={(e) => set('prescription', e.target.value)} />
        </div>
      </Card>
      <div className="mt-6">
        {query.isPending && <LoadingBlock />}
        {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
        {query.data &&
          (query.data.items.length ? (
            <ul className="grid gap-3 md:grid-cols-2">
              {query.data.items.map((m) => (
                <li key={m.id}>
                  <Link to={`/medicines/${m.id}`} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-300">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Pill className="h-5 w-5" aria-hidden="true" /></span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-slate-900">{m.name}</span>
                      {m.brandNames.length > 0 && <span className="block text-sm text-slate-600">Brands: {m.brandNames.join(', ')}</span>}
                      {m.category && <span className="block text-xs text-slate-500">{m.category}</span>}
                      <span className="mt-1.5 block"><MedicineBadges m={m} /></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Pill} title="No medicines found" description="Try the generic name (for example “paracetamol”). Medicines appear here after our team has added them with a source." />
          ))}
        <Pagination meta={query.data?.meta} onPageChange={(p) => set('page', p)} />
      </div>
    </div>
  );
}
