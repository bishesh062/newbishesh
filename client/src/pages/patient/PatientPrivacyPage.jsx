import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { Alert, Badge, Button, Card, CheckboxField, ConfirmDialog, DataTable, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, Pagination, SelectField, StatusBadge, TextField } from '../../components/ui/index.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { CONSENT_SCOPE_LABELS, consentsApi } from '../../services/care.js';
import { doctorsApi } from '../../services/doctors.js';
import { formatDate, formatDateTime } from '../../utils/format.js';

const ACTION_LABELS = {
  'patient.profile.view': 'Viewed your medical profile',
  'patient.records.list': 'Viewed your document list',
  'record.file.view': 'Opened one of your documents',
  'patient.prescriptions.list': 'Viewed your prescriptions',
  'prescription.view': 'Viewed a prescription',
  'prescription.versions.view': 'Viewed a prescription’s history',
  'prescription.pdf': 'Downloaded a prescription',
  'prescription.create': 'Issued a prescription',
  'prescription.amend': 'Changed a prescription',
  'prescription.revoke': 'Cancelled a prescription',
  'patient.assessments.list': 'Viewed your symptom checks',
  'assessment.view': 'Viewed a symptom check you attached',
  'patient.consultations.list': 'Viewed visit notes',
  'appointment.view': 'Viewed an appointment',
  'consultation.save': 'Wrote visit notes',
  'consultation.finalize': 'Finalised visit notes',
  'consultation.amend': 'Amended visit notes',
};

export default function PatientPrivacyPage() {
  useDocumentTitle('Privacy & consent');
  const queryClient = useQueryClient();
  const [granting, setGranting] = useState(false);
  const [revoking, setRevoking] = useState(null);
  const [page, setPage] = useState(1);
  const consents = useQuery({ queryKey: ['consents'], queryFn: consentsApi.list });
  const log = useQuery({ queryKey: ['access-log', page], queryFn: () => consentsApi.accessLog({ page }), placeholderData: keepPreviousData });
  const revoke = useMutation({
    mutationFn: (id) => consentsApi.revoke(id),
    onSuccess: () => {
      setRevoking(null);
      queryClient.invalidateQueries({ queryKey: ['consents'] });
    },
  });
  const active = consents.data?.filter((c) => c.status === 'active') ?? [];
  const past = consents.data?.filter((c) => c.status !== 'active') ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Privacy & consent" description="Doctors can see your health information only when you allow it. You can withdraw access at any time." actions={<Button icon={UserPlus} onClick={() => setGranting(true)}>Share with a doctor</Button>} />
      <Card title="Who can see your information">
        {consents.isPending && <LoadingBlock />}
        {consents.isError && <ErrorState error={consents.error} onRetry={consents.refetch} />}
        {consents.data && (active.length ? (
          <ul className="divide-y divide-slate-100">
            {active.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">{c.doctor.title ? `${c.doctor.title} ` : ''}{c.doctor.displayName} <span className="font-normal text-slate-500">· {c.doctor.specialization}</span></p>
                  <div className="mt-1 flex flex-wrap gap-1">{c.scopes.map((s) => <Badge key={s} tone="blue">{CONSENT_SCOPE_LABELS[s]?.split(' (')[0] ?? s}</Badge>)}</div>
                  <p className="mt-1 text-xs text-slate-500">Since {formatDate(c.grantedAt)} · {c.expiresAt ? `until ${formatDate(c.expiresAt)}` : 'until you withdraw it'}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setRevoking(c)}>Withdraw access</Button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={ShieldCheck} title="You are not sharing information with any doctor" description="Doctors still see the appointments you book with them and the notes and prescriptions they write for you." />
        ))}
        {past.length > 0 && (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-slate-600">Ended or withdrawn ({past.length})</summary>
            <ul className="mt-2 space-y-1">
              {past.map((c) => (
                <li key={c.id} className="flex items-center gap-2">{c.doctor.displayName} <StatusBadge status={c.status} /> <span className="text-xs text-slate-500">{c.revokedAt ? formatDate(c.revokedAt) : c.expiresAt ? formatDate(c.expiresAt) : ''}</span></li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <Card title="Access history" description="Every time someone other than you opens your health information, it is recorded here.">
        {log.isPending && <LoadingBlock />}
        {log.isError && <ErrorState error={log.error} onRetry={log.refetch} />}
        {log.data &&
          (log.data.items.length ? (
            <DataTable
              caption="Access history"
              rows={log.data.items}
              columns={[
                { key: 'when', header: 'When', render: (e) => <span className="whitespace-nowrap">{formatDateTime(e.createdAt)}</span> },
                { key: 'who', header: 'Who', render: (e) => e.actor?.name ?? 'System' },
                { key: 'what', header: 'What', render: (e) => ACTION_LABELS[e.action] ?? e.action },
                { key: 'outcome', header: 'Result', render: (e) => (e.outcome === 'denied' ? <Badge tone="red">Blocked</Badge> : <Badge tone="green">Allowed</Badge>) },
              ]}
            />
          ) : (
            <p className="text-sm text-slate-600">No one else has accessed your information.</p>
          ))}
        <Pagination meta={log.data?.meta} onPageChange={setPage} />
      </Card>

      {granting && <GrantDialog onClose={() => setGranting(false)} />}
      <ConfirmDialog open={Boolean(revoking)} onClose={() => setRevoking(null)} onConfirm={() => revoke.mutate(revoking.id)} loading={revoke.isPending} title="Withdraw access?" message={`${revoking?.doctor.displayName} will immediately lose access to the information you shared.`} confirmLabel="Withdraw access" cancelLabel="Keep sharing">
        {revoke.isError && <Alert tone="error" className="mt-2">{apiErrorMessage(revoke.error)}</Alert>}
      </ConfirmDialog>
    </div>
  );
}

function GrantDialog({ onClose }) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [doctor, setDoctor] = useState(null);
  const [scopes, setScopes] = useState(['profile']);
  const [expires, setExpires] = useState('30');
  const debounced = useDebounce(q);
  const search = useQuery({ queryKey: ['doctor-search', debounced], queryFn: () => doctorsApi.search({ q: debounced, limit: 6 }), enabled: debounced.length >= 2 && !doctor });
  const grant = useMutation({
    mutationFn: () => consentsApi.grant({ practitionerProfileId: doctor.id, scopes, ...(expires ? { expiresInDays: Number(expires) } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['consents'] });
      onClose();
    },
  });
  const toggle = (s) => setScopes(scopes.includes(s) ? scopes.filter((x) => x !== s) : [...scopes, s]);
  return (
    <Modal
      open
      onClose={onClose}
      title="Share information with a doctor"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!doctor || !scopes.length} loading={grant.isPending} onClick={() => grant.mutate()}>Share</Button>
        </>
      }
    >
      <div className="space-y-4">
        {doctor ? (
          <div className="flex items-center justify-between rounded-md bg-slate-50 p-3 text-sm">
            <span><span className="font-medium">{doctor.title} {doctor.displayName}</span> · {doctor.specialization}</span>
            <Button size="sm" variant="ghost" onClick={() => setDoctor(null)}>Change</Button>
          </div>
        ) : (
          <div>
            <TextField label="Find a verified doctor" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or NMC number" />
            <ul className="mt-2 divide-y divide-slate-100">
              {search.data?.items.map((d) => (
                <li key={d.id}><button type="button" className="w-full py-2 text-left text-sm hover:bg-slate-50" onClick={() => setDoctor(d)}><span className="font-medium">{d.title} {d.displayName}</span> · {d.specialization} · NMC {d.licenseNumber}</button></li>
              ))}
              {search.data?.items.length === 0 && <li className="py-2 text-sm text-slate-600">No verified doctors match.</li>}
            </ul>
          </div>
        )}
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What to share</legend>
          <div className="space-y-2">
            {Object.entries(CONSENT_SCOPE_LABELS).map(([key, label]) => (
              <CheckboxField key={key} label={label} checked={scopes.includes(key)} onChange={() => toggle(key)} />
            ))}
          </div>
        </fieldset>
        <SelectField label="For how long" value={expires} onChange={(e) => setExpires(e.target.value)} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }, { value: '', label: 'Until I withdraw it' }]} />
        {grant.isError && <Alert tone="error">{apiErrorMessage(grant.error)}</Alert>}
      </div>
    </Modal>
  );
}
