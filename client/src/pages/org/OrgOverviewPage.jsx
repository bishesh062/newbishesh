import { CheckCircle2, Circle } from 'lucide-react';
import { Alert, Button, Card, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { titleCase } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';
import { PharmacyOverviewWidgets, HospitalOverviewWidgets } from './OrgOverviewWidgets.jsx';

export default function OrgOverviewPage() {
  const { data: org, isPending, isError, error, refetch, orgId, can } = useOrganization();
  useDocumentTitle(org?.name);
  if (isPending) return <LoadingBlock />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const steps = [
    { done: Boolean(org.contact?.phone && org.address?.district), label: 'Contact details and address' },
    { done: Boolean(org.location), label: 'Location set on the map' },
    { done: (org.verificationDocuments?.length ?? 0) > 0, label: 'Registration / licence documents uploaded' },
    { done: ['pending', 'verified'].includes(org.verificationStatus), label: 'Submitted for verification' },
    { done: org.verificationStatus === 'verified', label: 'Verified by the platform administrator' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={org.name} description={`${titleCase(org.type)} · ${org.address?.municipality ?? ''}${org.address?.district ? `, ${org.address.district}` : ''}`}>
        <div className="mt-2"><StatusBadge status={org.verificationStatus} /></div>
      </PageHeader>

      {org.verificationStatus === 'rejected' && (
        <Alert tone="error" title="Verification was not approved">{org.verificationNotes ?? 'Update the details and submit again.'}</Alert>
      )}
      {org.verificationStatus === 'suspended' && <Alert tone="error" title="This organization is suspended">{org.verificationNotes ?? 'Contact the platform administrator.'}</Alert>}

      {org.verificationStatus !== 'verified' && (
        <Card title="Verification checklist" description="Your organization is listed publicly only after verification." actions={can('org.profile.manage') && <Button to={`/org/${orgId}/profile`} size="sm">Complete profile</Button>}>
          <ol className="space-y-2">
            {steps.map((s) => (
              <li key={s.label} className="flex items-center gap-2 text-sm">
                {s.done ? <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" /> : <Circle className="h-5 w-5 text-slate-300" aria-hidden="true" />}
                <span className={s.done ? 'text-slate-900' : 'text-slate-600'}>{s.label}</span>
                <span className="sr-only">{s.done ? '(done)' : '(to do)'}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {org.type === 'pharmacy' ? <PharmacyOverviewWidgets org={org} can={can} /> : <HospitalOverviewWidgets org={org} can={can} />}
    </div>
  );
}
