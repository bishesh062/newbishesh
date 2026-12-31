/**
 * Emergency help — public, no login. The guidance renders immediately from bundled content;
 * phone numbers and nearby hospitals load in the background (numbers are cached for offline use),
 * and nothing on the page waits for the map.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Phone, ShieldAlert, Siren } from 'lucide-react';
import { Alert, Badge, Button, DemoBadge, LoadingBlock, SelectField } from '../../components/ui/index.js';
import { NearbyHospitals } from '../../components/care/NearbyHospitals.jsx';
import { RED_FLAGS } from '../../data/redFlags.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { CATEGORY_LABELS, cachedContacts, emergencyApi } from '../../services/emergency.js';
import { formatDate, formatDateTime } from '../../utils/format.js';

export default function EmergencyPage() {
  useDocumentTitle('Emergency help');
  return (
    <div className="pb-12">
      <section className="bg-red-700 text-white">
        <div className="container-page py-8">
          <h1 className="flex items-center gap-3 text-3xl font-bold text-white"><Siren className="h-9 w-9" aria-hidden="true" />Emergency help</h1>
          <p className="mt-3 max-w-2xl text-lg">If someone’s life may be in danger, <strong>call emergency services now</strong> or go to the nearest hospital emergency department. Do not wait for an online consultation.</p>
          <ol className="mt-4 max-w-2xl list-decimal space-y-1 pl-6 text-red-50">
            <li>Make sure you and the person are safe from further danger.</li>
            <li>Call for help — use a number below, or ask someone nearby to call while you stay with the person.</li>
            <li>If the person is unresponsive but breathing, lay them on their side. If they are not breathing, start CPR if you are trained.</li>
            <li>Press firmly on any heavy bleeding with a clean cloth.</li>
          </ol>
        </div>
      </section>
      <div className="container-page mt-8 grid gap-8 lg:grid-cols-2">
        <EmergencyNumbers />
        <NearbyHospitals />
      </div>
      <section className="container-page mt-10" aria-labelledby="first-aid-heading">
        <h2 id="first-aid-heading" className="text-xl font-semibold">What to do while you get help</h2>
        <p className="mt-1 text-sm text-slate-600">General first-aid guidance only. Follow instructions from emergency services.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {RED_FLAGS.map((f) => (
            <details key={f.id} className="rounded-lg border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer font-medium">{f.question}</summary>
              <p className="mt-2 text-sm text-slate-700">{f.advice}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function EmergencyNumbers() {
  const { data: meta } = useMeta();
  const [district, setDistrict] = useState(() => cachedContacts()?.params?.district ?? '');
  const cache = cachedContacts();
  // Saved numbers for the district on screen. React Query drops placeholder data once a request
  // fails, so the offline fallback below uses this copy directly rather than relying on it.
  const saved = cache && (cache.params?.district ?? '') === district ? cache.data : undefined;
  const query = useQuery({
    queryKey: ['emergency-contacts', district],
    queryFn: () => emergencyApi.contacts(district ? { district } : {}),
    placeholderData: saved,
    retry: 1,
  });
  const districts = Object.values(meta?.provinces ?? {}).flat().sort();
  const offlineCopy = query.isError && !query.data ? saved : undefined;
  const contacts = query.data ?? offlineCopy ?? [];
  return (
    <section aria-labelledby="numbers-heading">
      <h2 id="numbers-heading" className="text-xl font-semibold">Emergency numbers</h2>
      <div className="mt-3 max-w-xs"><SelectField label="Show local numbers for" options={districts} placeholder="National numbers only" value={district} onChange={(e) => setDistrict(e.target.value)} /></div>
      {offlineCopy && <Alert tone="warning" className="mt-3">You appear to be offline. Showing numbers saved on {formatDateTime(cache.savedAt)}.</Alert>}
      {query.isError && !query.data && !offlineCopy && <Alert tone="error" className="mt-3">Could not load emergency numbers ({apiErrorMessage(query.error)}). Call your local emergency number.</Alert>}
      {query.isPending && !query.data && <LoadingBlock label="Loading numbers…" />}
      {query.data && contacts.length === 0 && (
        <Alert tone="warning" className="mt-3" title="No numbers have been added yet">
          Our team has not yet added emergency numbers for this area. Call your local emergency number, or go directly to the nearest hospital.
        </Alert>
      )}
      <ul className="mt-4 space-y-3">
        {contacts.map((c) => (
          <li key={c.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{c.name}</p>
                <p className="text-sm text-slate-600">{CATEGORY_LABELS[c.category]}{c.available24x7 ? ' · 24 hours' : ''}{c.coverage.scope !== 'national' ? ` · ${c.coverage.district ?? c.coverage.province}` : ''}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {c.verified ? (
                    <Badge tone="green" icon={BadgeCheck}>Verified {c.verifiedAt ? formatDate(c.verifiedAt) : ''}</Badge>
                  ) : (
                    <Badge tone="amber" icon={ShieldAlert}>Not yet verified — confirm locally</Badge>
                  )}
                  <DemoBadge show={c.isDemoData} />
                </div>
                {c.description && <p className="mt-2 text-sm text-slate-700">{c.description}</p>}
                {c.source && <p className="mt-1 text-xs text-slate-500">Source: {c.source.url ? <a href={c.source.url} target="_blank" rel="noopener noreferrer" className="underline">{c.source.name ?? c.source.url}</a> : c.source.name}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Button href={`tel:${c.phone}`} variant="danger" size="lg" icon={Phone}>{c.phone}</Button>
                {c.alternatePhones.map((p) => <Button key={p} href={`tel:${p}`} variant="secondary" size="sm" icon={Phone}>{p}</Button>)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
