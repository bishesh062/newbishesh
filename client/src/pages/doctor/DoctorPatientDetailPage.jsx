import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Lock } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge, Tabs } from '../../components/ui/index.js';
import { AppointmentRow } from '../../components/care/AppointmentSummary.jsx';
import { LevelBadge } from '../../components/care/AssessmentResult.jsx';
import { ConsultationNotesView } from '../../components/care/ConsultationNotesView.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { careApi } from '../../services/care.js';
import { openPrivateFile } from '../../services/organizations.js';
import { formatDate, formatDateTime, titleCase } from '../../utils/format.js';

export default function DoctorPatientDetailPage() {
  const { patientId } = useParams();
  const [tab, setTab] = useState('overview');
  const query = useQuery({ queryKey: ['care-patient', patientId], queryFn: () => careApi.patient(patientId) });
  useDocumentTitle(query.data?.patient.name ?? 'Patient');
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const { patient, consent, profile, appointments } = query.data;
  const scopes = consent?.scopes ?? [];
  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'records', label: 'Documents' },
    { key: 'prescriptions', label: 'Prescriptions' },
    { key: 'consultations', label: 'Visit notes' },
    { key: 'assessments', label: 'Symptom checks' },
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Button to="/doctor/patients" variant="ghost" size="sm" icon={ArrowLeft}>All patients</Button>
      <PageHeader title={patient.name} description={consent ? `Sharing ${scopes.length} type(s) of information with you${consent.expiresAt ? ` until ${formatDate(consent.expiresAt)}` : ''}. Every view is logged and visible to the patient.` : 'This patient is not sharing health information with you.'} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Patient information" />
      {tab === 'overview' && (
        <>
          {scopes.includes('profile') && profile ? <ProfileSummary profile={profile} /> : <NotShared what="medical profile" />}
          <Card title="Appointments with you">
            {appointments.length ? <div className="space-y-2">{appointments.map((a) => <AppointmentRow key={a.id} a={a} perspective="doctor" to={`/doctor/appointments/${a.id}`} />)}</div> : <p className="text-sm text-slate-600">None.</p>}
          </Card>
        </>
      )}
      {tab === 'records' && (scopes.includes('records') ? <RecordsTab patientId={patientId} /> : <NotShared what="documents" />)}
      {tab === 'prescriptions' && (scopes.includes('prescriptions') ? <PrescriptionsTab patientId={patientId} /> : <NotShared what="prescription history" />)}
      {tab === 'consultations' && (scopes.includes('consultations') ? <ConsultationsTab patientId={patientId} /> : <NotShared what="visit notes from other doctors" />)}
      {tab === 'assessments' && (scopes.includes('assessments') ? <AssessmentsTab patientId={patientId} /> : <NotShared what="saved symptom checks" />)}
    </div>
  );
}

function NotShared({ what }) {
  return <EmptyState icon={Lock} title={`The patient has not shared their ${what}`} description="Patients choose what to share when booking, or under Privacy & consent." />;
}

function ProfileList({ title, items, render }) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length ? <ul className="mt-1 list-disc pl-5 text-sm">{items.map((x) => <li key={x.id}>{render(x)}</li>)}</ul> : <p className="text-sm text-slate-500">None recorded</p>}
    </div>
  );
}

function ProfileSummary({ profile: p }) {
  return (
    <Card title="Medical profile" description={`Last updated ${formatDateTime(p.updatedAt)} · entered by the patient`}>
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-slate-500">Age</dt><dd>{p.age ?? '—'}</dd></div>
        <div><dt className="text-slate-500">Sex</dt><dd>{p.sex ? titleCase(p.sex) : '—'}</dd></div>
        <div><dt className="text-slate-500">Blood group</dt><dd>{p.bloodGroup === 'unknown' ? 'Unknown' : p.bloodGroup}</dd></div>
        <div><dt className="text-slate-500">District</dt><dd>{p.address?.district ?? '—'}</dd></div>
      </dl>
      {p.allergies.length > 0 && <Alert tone="warning" title="Allergies" className="mb-4">{p.allergies.map((x) => `${x.substance}${x.reaction ? ` (${x.reaction})` : ''}${x.severity && x.severity !== 'unknown' ? ` — ${x.severity}` : ''}`).join('; ')}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <ProfileList title="Conditions" items={p.conditions} render={(x) => `${x.name} (${x.status})`} />
        <ProfileList title="Current medicines" items={p.currentMedications} render={(x) => [x.name, x.dose, x.frequency].filter(Boolean).join(' · ')} />
        <ProfileList title="Past history" items={p.pastHistory} render={(x) => `${titleCase(x.type)}: ${x.description}${x.date ? ` (${formatDate(x.date)})` : ''}`} />
        <ProfileList title="Emergency contacts" items={p.emergencyContacts} render={(x) => `${x.name}${x.relationship ? ` (${x.relationship})` : ''} · ${x.phone}`} />
      </div>
    </Card>
  );
}

function RecordsTab({ patientId }) {
  const [error, setError] = useState('');
  const query = useQuery({ queryKey: ['care-records', patientId], queryFn: () => careApi.records(patientId) });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data.items.length) return <EmptyState title="No documents" />;
  return (
    <Card>
      {error && <Alert tone="error" className="mb-2">{error}</Alert>}
      <ul className="divide-y divide-slate-100">
        {query.data.items.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span><span className="font-medium">{r.title}</span> <Badge>{titleCase(r.recordType)}</Badge><span className="block text-xs text-slate-500">{r.recordDate ? formatDate(r.recordDate) : 'No date'}{r.providerName ? ` · ${r.providerName}` : ''}</span></span>
            <Button size="sm" variant="secondary" onClick={() => openPrivateFile(r.file.url, r.file.originalName).catch((e) => setError(apiErrorMessage(e)))}>Open</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PrescriptionsTab({ patientId }) {
  const query = useQuery({ queryKey: ['care-prescriptions', patientId], queryFn: () => careApi.prescriptions(patientId) });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data.items.length) return <EmptyState title="No prescriptions" />;
  return (
    <Card>
      <ul className="divide-y divide-slate-100">
        {query.data.items.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span><span className="font-medium">{p.items.map((i) => `${i.name}${i.strength ? ` ${i.strength}` : ''}`).join(', ')}</span><span className="block text-xs text-slate-500">{formatDate(p.issuedAt)} · {p.doctor.displayName} · {p.referenceCode} v{p.version}</span></span>
            <span className="flex items-center gap-2"><StatusBadge status={p.status} /><Button size="sm" variant="secondary" to={`/doctor/prescriptions/${p.id}`}>Open</Button></span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ConsultationsTab({ patientId }) {
  const query = useQuery({ queryKey: ['care-consultations', patientId], queryFn: () => careApi.consultations(patientId) });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data.length) return <EmptyState title="No finalised visit notes" />;
  return <div className="space-y-4">{query.data.map((c) => <ConsultationNotesView key={c.id} consultation={c} title={`Visit notes — ${formatDate(c.finalizedAt)}`} />)}</div>;
}

function AssessmentsTab({ patientId }) {
  const query = useQuery({ queryKey: ['care-assessments', patientId], queryFn: () => careApi.assessments(patientId) });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  if (!query.data.items.length) return <EmptyState title="No saved symptom checks" />;
  return (
    <Card description="Rule-based triage from the patient’s own answers — not a clinical assessment.">
      <ul className="divide-y divide-slate-100 text-sm">
        {query.data.items.map((a) => (
          <li key={a.id} className="py-2">
            <span className="flex items-center gap-2 font-medium">{a.result.headline} <LevelBadge level={a.level} /></span>
            <span className="block text-xs text-slate-500">{formatDateTime(a.createdAt)} · {a.result.matchedSymptoms.map((s) => s.label).join(', ') || 'danger signs reported'}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

