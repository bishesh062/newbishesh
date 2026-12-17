import { useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText } from 'lucide-react';
import { Alert, Badge, Button, Card, DemoBadge, ErrorState, LoadingBlock, PageHeader, StatusBadge, TextAreaField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { adminApi } from '../../services/admin.js';
import { apiErrorMessage } from '../../services/api.js';
import { openPrivateFile } from '../../services/organizations.js';
import { formatDate, formatDateTime, formatFileSize, formatNPR, titleCase } from '../../utils/format.js';
import { DAY_NAMES } from '../../services/doctors.js';

/** Which decisions are possible from each status (mirrors the server's transition rules). */
const DECISIONS = {
  pending: ['verify', 'reject', 'suspend'],
  verified: ['suspend'],
  suspended: ['reinstate'],
  rejected: [],
  draft: [],
};
const DECISION_LABELS = { verify: 'Verify', reject: 'Reject', suspend: 'Suspend', reinstate: 'Reinstate' };
const NOTES_REQUIRED = new Set(['reject', 'suspend']);

export default function AdminReviewPage() {
  const { kind, id } = useParams();
  const isDoctor = kind === 'practitioner';
  useDocumentTitle(isDoctor ? 'Review doctor' : 'Review organization');
  const query = useQuery({
    queryKey: ['admin-review', kind, id],
    queryFn: () => (isDoctor ? adminApi.practitioner(id) : adminApi.organization(id)),
  });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const data = query.data;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Button to="/admin/verifications" variant="ghost" size="sm" icon={ArrowLeft}>Back to queue</Button>
      <PageHeader
        title={isDoctor ? `${data.title ?? ''} ${data.displayName}`.trim() : data.name}
        description={isDoctor ? `${data.specialization} · ${data.licenseCouncil} registration ${data.licenseNumber}` : `${titleCase(data.type)} · Registration ${data.registrationNumber}`}
        actions={<><StatusBadge status={data.verificationStatus} /> <DemoBadge show={data.isDemoData} /></>}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">{isDoctor ? <DoctorDetails data={data} /> : <OrganizationDetails data={data} />}</div>
        <div className="space-y-6">
          <DecisionCard kind={kind} id={id} status={data.verificationStatus} />
          {data.verificationNotes && (
            <Card title="Last decision notes">
              <p className="whitespace-pre-wrap text-sm">{data.verificationNotes}</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function DecisionCard({ kind, id, status }) {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState(null);
  const [notes, setNotes] = useState('');
  const [localError, setLocalError] = useState('');
  const mutation = useMutation({
    mutationFn: () => adminApi.decide(kind, id, { decision, ...(notes.trim() ? { notes: notes.trim() } : {}) }),
    onSuccess: () => {
      setDecision(null);
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['admin-review', kind, id] });
      queryClient.invalidateQueries({ queryKey: ['admin-verifications'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
  });
  const options = DECISIONS[status] ?? [];

  const submit = (e) => {
    e.preventDefault();
    if (NOTES_REQUIRED.has(decision) && !notes.trim()) {
      setLocalError('Explain the reason. The applicant will see these notes.');
      return;
    }
    setLocalError('');
    mutation.mutate();
  };

  return (
    <Card title="Decision" description="Verify only after checking the registration with the issuing authority (e.g. NMC, DDA). Every decision is recorded in the audit log.">
      {mutation.isSuccess && <Alert tone="success" className="mb-3">Decision recorded.</Alert>}
      {mutation.isError && <Alert tone="error" className="mb-3">{apiErrorMessage(mutation.error)}</Alert>}
      {options.length === 0 ? (
        <p className="text-sm text-slate-600">{status === 'draft' ? 'The applicant has not submitted this for review yet.' : 'No further action is available for this status.'}</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Action</legend>
            <div className="flex flex-wrap gap-2">
              {options.map((d) => (
                <Button key={d} variant={decision === d ? (d === 'verify' || d === 'reinstate' ? 'primary' : 'danger') : 'secondary'} size="sm" aria-pressed={decision === d} onClick={() => setDecision(d)}>
                  {DECISION_LABELS[d]}
                </Button>
              ))}
            </div>
          </fieldset>
          {decision && (
            <>
              <TextAreaField
                label={NOTES_REQUIRED.has(decision) ? 'Reason (required, shared with the applicant)' : 'Notes (optional)'}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                error={localError}
                rows={4}
                maxLength={1000}
              />
              <Button type="submit" loading={mutation.isPending} className="w-full">Confirm: {DECISION_LABELS[decision]}</Button>
            </>
          )}
        </form>
      )}
    </Card>
  );
}

function DocumentList({ documents }) {
  const [error, setError] = useState('');
  if (!documents?.length) return <p className="text-sm text-red-700">No documents uploaded.</p>;
  return (
    <>
      {error && <Alert tone="error" className="mb-2">{error}</Alert>}
      <ul className="divide-y divide-slate-100">
        {documents.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="truncate">{d.originalName}</span>
              <span className="text-xs text-slate-500">{formatFileSize(d.size)}</span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => openPrivateFile(d.url).catch((e) => setError(apiErrorMessage(e)))}>Open</Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Detail({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || '—'}</dd>
    </div>
  );
}

function DoctorDetails({ data }) {
  return (
    <>
      {data.duplicateLicenseProfiles?.length > 0 && (
        <Alert tone="warning" title="Same registration number found on other profiles">
          <ul className="list-disc pl-5">
            {data.duplicateLicenseProfiles.map((d) => (
              <li key={d.id}>{d.displayName} — {titleCase(d.verificationStatus)}</li>
            ))}
          </ul>
        </Alert>
      )}
      <Card title="Account">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Name">{data.account?.name}</Detail>
          <Detail label="Email">{data.account?.email} {data.account?.emailVerified ? <Badge tone="green">verified</Badge> : <Badge tone="amber">unverified</Badge>}</Detail>
          <Detail label="Phone">{data.account?.phone}</Detail>
          <Detail label="Account status">{titleCase(data.account?.status ?? '')}</Detail>
        </dl>
      </Card>
      <Card title="Professional details">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Registration">{data.licenseCouncil} · {data.licenseNumber}</Detail>
          <Detail label="Specialization">{data.specialization}</Detail>
          <Detail label="Experience">{data.experienceYears != null ? `${data.experienceYears} years` : null}</Detail>
          <Detail label="Consultation fee">{data.consultationFee != null ? formatNPR(data.consultationFee) : null}</Detail>
          <Detail label="Practice address">{[data.practiceAddress?.street, data.practiceAddress?.municipality, data.practiceAddress?.district, data.practiceAddress?.province].filter(Boolean).join(', ')}</Detail>
          <Detail label="Contact phone">{data.contactPhone}</Detail>
          <Detail label="Submitted">{data.submittedAt ? formatDateTime(data.submittedAt) : null}</Detail>
          <Detail label="Languages">{data.languages?.join(', ')}</Detail>
        </dl>
        <h3 className="mt-5 text-sm font-semibold">Qualifications</h3>
        <ul className="mt-1 list-disc pl-5 text-sm">
          {data.qualifications.map((q, i) => (
            <li key={i}>{q.degree}{q.institution ? `, ${q.institution}` : ''}{q.year ? ` (${q.year})` : ''}</li>
          ))}
        </ul>
        {data.bio && <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">{data.bio}</p>}
      </Card>
      <Card title="Credential documents" description="Opening a document is recorded in the audit log.">
        <DocumentList documents={data.credentialDocuments} />
      </Card>
      {data.availability?.length > 0 && (
        <Card title="Availability">
          <ul className="text-sm">
            {data.availability.map((a) => (
              <li key={a.id}>{DAY_NAMES[a.dayOfWeek]} {a.startTime}–{a.endTime} ({a.mode})</li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function OrganizationDetails({ data }) {
  const d = data.details ?? {};
  const isPharmacy = data.type === 'pharmacy';
  return (
    <>
      {!data.location && <Alert tone="warning">No map location set.</Alert>}
      <Card title="Organization">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="Registration">{data.registrationNumber}{data.registrationAuthority ? ` · ${data.registrationAuthority}` : ''}</Detail>
          <Detail label="Phone">{data.contact?.phone}</Detail>
          <Detail label="Emergency phone">{data.contact?.emergencyPhone}</Detail>
          <Detail label="Email">{data.contact?.email}</Detail>
          <Detail label="Website">{data.contact?.website}</Detail>
          <Detail label="Address">{[data.address?.street, data.address?.ward ? `Ward ${data.address.ward}` : null, data.address?.municipality, data.address?.district, data.address?.province].filter(Boolean).join(', ')}</Detail>
          <Detail label="Location">{data.location ? `${data.location.lat.toFixed(5)}, ${data.location.lng.toFixed(5)}` : null}</Detail>
          <Detail label="Submitted">{data.submittedAt ? formatDateTime(data.submittedAt) : null}</Detail>
        </dl>
        {data.description && <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">{data.description}</p>}
      </Card>
      {isPharmacy ? (
        <Card title="Pharmacy licence">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Licence number">{d.licenseNumber}</Detail>
            <Detail label="Authority">{d.licenseAuthority}</Detail>
            <Detail label="Expires">{d.licenseExpiresOn ? formatDate(d.licenseExpiresOn) : null}</Detail>
            <Detail label="Owner">{d.ownerName}</Detail>
            <Detail label="Responsible pharmacist">{[d.responsiblePharmacist?.name, d.responsiblePharmacist?.registrationNumber && `Reg. ${d.responsiblePharmacist.registrationNumber}`, d.responsiblePharmacist?.phone].filter(Boolean).join(' · ')}</Detail>
          </dl>
        </Card>
      ) : (
        <Card title="Hospital details">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Type">{titleCase(d.hospitalType ?? '')}</Detail>
            <Detail label="Emergency">{d.emergency?.available ? `Yes${d.emergency.is24x7 ? ', 24/7' : ''}` : 'Not listed'}</Detail>
            <Detail label="Departments">{d.departments?.map((x) => x.name).join(', ')}</Detail>
            <Detail label="Total beds">{d.totalBeds}</Detail>
          </dl>
        </Card>
      )}
      <Card title="Verification documents" description="Opening a document is recorded in the audit log.">
        <DocumentList documents={data.verificationDocuments} />
      </Card>
      <Card title="Members">
        <ul className="divide-y divide-slate-100 text-sm">
          {data.members.map((m) => (
            <li key={m.id} className="flex items-center justify-between py-2">
              <span>{m.user?.name} <span className="text-slate-500">· {m.user?.email}</span></span>
              <span className="flex gap-1">
                {m.isOwner && <Badge tone="brand">Owner</Badge>}
                <Badge>{titleCase(m.role)}</Badge>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
