import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { Alert, Button, Card, EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { doctorsApi } from '../../services/doctors.js';
import { formatDate } from '../../utils/format.js';

export default function DoctorAffiliationsPage() {
  useDocumentTitle('Hospital affiliations');
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['doctor-affiliations'], queryFn: doctorsApi.affiliations });
  const respond = useMutation({
    mutationFn: ({ id, action }) => doctorsApi.respondAffiliation(id, action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['doctor-affiliations'] });
      queryClient.invalidateQueries({ queryKey: ['doctor-me'] });
    },
  });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Hospital affiliations"
        description="Hospitals can invite you, or you can request to join a verified hospital from its public profile. Affiliations appear on your profile once both sides agree."
        actions={<Button to="/hospitals" variant="secondary" icon={Building2}>Find hospitals</Button>}
      />
      {respond.isError && <Alert tone="error" className="mb-4">{apiErrorMessage(respond.error)}</Alert>}
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data?.length === 0 && <EmptyState icon={Building2} title="No affiliations yet" description="Invitations from hospitals will appear here." />}
      <div className="space-y-3">
        {query.data?.map((a) => (
          <Card key={a.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">{a.organization.name}</p>
                <p className="text-sm text-slate-600">
                  {a.organization.district ?? ''}
                  {a.department ? ` · ${a.department}` : ''} · {a.initiatedBy === 'organization' ? 'Invited by hospital' : 'Requested by you'} on {formatDate(a.createdAt)}
                </p>
                {a.message && <p className="mt-1 text-sm italic text-slate-600">“{a.message}”</p>}
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={a.status} />
                {a.status === 'invited' && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => respond.mutate({ id: a.id, action: 'decline' })}>Decline</Button>
                    <Button size="sm" onClick={() => respond.mutate({ id: a.id, action: 'accept' })} loading={respond.isPending && respond.variables?.id === a.id}>Accept</Button>
                  </>
                )}
                {['active', 'requested'].includes(a.status) && (
                  <Button size="sm" variant="ghost" className="text-red-700" onClick={() => respond.mutate({ id: a.id, action: 'end' })}>
                    {a.status === 'requested' ? 'Withdraw' : 'End'}
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
