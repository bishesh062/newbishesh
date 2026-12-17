import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Mail } from 'lucide-react';
import { Alert, Button, Card, EmptyState, ErrorState, LoadingBlock } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { api, apiErrorMessage, unwrap } from '../../services/api.js';
import { formatDate, titleCase } from '../../utils/format.js';

export default function InvitationsPage() {
  useDocumentTitle('Invitations');
  const { user, reloadAccount } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['invitations'], queryFn: async () => unwrap(await api.get('/memberships/invitations')) });

  const respond = useMutation({
    mutationFn: ({ id, action }) => api.post(`/memberships/${id}/${action}`),
    onSuccess: async (res, { action }) => {
      await queryClient.invalidateQueries({ queryKey: ['invitations'] });
      await reloadAccount();
      if (action === 'accept') navigate(`/org/${res.data.data.organizationId}`);
    },
  });

  return (
    <div className="container-page max-w-2xl py-12">
      <h1 className="mb-6 text-2xl font-semibold">Invitations</h1>
      {!user?.emailVerified && <Alert tone="warning" className="mb-4">Verify your email address to see and accept invitations sent to {user?.email}.</Alert>}
      {respond.isError && <Alert tone="error" className="mb-4">{apiErrorMessage(respond.error)}</Alert>}
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data?.length === 0 && <EmptyState icon={Mail} title="No pending invitations" />}
      <div className="space-y-3">
        {query.data?.map((inv) => (
          <Card key={inv.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">{inv.organization.name}</p>
                <p className="text-sm text-slate-600">
                  {titleCase(inv.organization.type)} · Role: {inv.roleLabel} · Invited {formatDate(inv.invitedAt)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => respond.mutate({ id: inv.id, action: 'decline' })} disabled={respond.isPending}>Decline</Button>
                <Button size="sm" onClick={() => respond.mutate({ id: inv.id, action: 'accept' })} loading={respond.isPending && respond.variables?.id === inv.id}>Accept</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
