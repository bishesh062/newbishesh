import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus, Stethoscope } from 'lucide-react';
import { Alert, Button, DataTable, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, StatusBadge, TextField } from '../../components/ui/index.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { doctorsApi } from '../../services/doctors.js';
import { affiliationsApi } from '../../services/organizations.js';
import { formatDate } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

export default function OrgDoctorsPage() {
  useDocumentTitle('Doctors');
  const { orgId, data: org } = useOrganization();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const query = useQuery({ queryKey: ['org-affiliations', orgId], queryFn: () => affiliationsApi.list(orgId) });
  const respond = useMutation({
    mutationFn: ({ id, action }) => affiliationsApi.respond(orgId, id, action),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['org-affiliations', orgId] }),
  });
  const verified = org?.verificationStatus === 'verified';

  return (
    <div>
      <PageHeader
        title="Affiliated doctors"
        description="Doctors appear on your public profile once they accept your invitation (or you accept their request)."
        actions={<Button icon={UserPlus} onClick={() => setInviteOpen(true)} disabled={!verified}>Invite a doctor</Button>}
      />
      {!verified && <Alert tone="info" className="mb-4">Doctor affiliations become available after your hospital is verified.</Alert>}
      {respond.isError && <Alert tone="error" className="mb-4">{apiErrorMessage(respond.error)}</Alert>}
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.length ? (
          <DataTable
            caption="Doctor affiliations"
            rows={query.data}
            columns={[
              { key: 'doctor', header: 'Doctor', render: (a) => <div><p className="font-medium">{a.practitioner.displayName}</p><p className="text-xs text-slate-500">{a.practitioner.specialization} · NMC {a.practitioner.licenseNumber}</p></div> },
              { key: 'department', header: 'Department', render: (a) => a.department ?? '—' },
              { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} label={a.status === 'requested' ? 'Requested by doctor' : undefined} /> },
              { key: 'since', header: 'Since', render: (a) => formatDate(a.startedAt ?? a.createdAt) },
              {
                key: 'actions',
                header: <span className="sr-only">Actions</span>,
                className: 'text-right',
                render: (a) => (
                  <div className="flex justify-end gap-2">
                    {a.status === 'requested' && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => respond.mutate({ id: a.id, action: 'decline' })}>Decline</Button>
                        <Button size="sm" onClick={() => respond.mutate({ id: a.id, action: 'accept' })}>Accept</Button>
                      </>
                    )}
                    {['active', 'invited'].includes(a.status) && (
                      <Button size="sm" variant="ghost" className="text-red-700" onClick={() => respond.mutate({ id: a.id, action: 'end' })}>{a.status === 'invited' ? 'Cancel invitation' : 'End'}</Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        ) : (
          <EmptyState icon={Stethoscope} title="No affiliated doctors yet" />
        ))}
      {inviteOpen && <InviteDoctorDialog orgId={orgId} onClose={() => setInviteOpen(false)} />}
    </div>
  );
}

function InviteDoctorDialog({ orgId, onClose }) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [department, setDepartment] = useState('');
  const debounced = useDebounce(q);
  const results = useQuery({ queryKey: ['doctor-search', debounced], queryFn: () => doctorsApi.search({ q: debounced, limit: 8 }), enabled: debounced.length >= 2 });
  const invite = useMutation({
    mutationFn: (practitionerProfileId) => affiliationsApi.invite(orgId, { practitionerProfileId, ...(department ? { department } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-affiliations', orgId] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title="Invite a verified doctor" description="Search by name, specialization or NMC number. Only verified doctors can be invited.">
      <div className="space-y-4">
        <TextField label="Search doctors" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Sharma or 12345" />
        <TextField label="Department (optional)" value={department} onChange={(e) => setDepartment(e.target.value)} />
        {invite.isError && <Alert tone="error">{apiErrorMessage(invite.error)}</Alert>}
        {results.isFetching && <LoadingBlock label="Searching…" />}
        <ul className="divide-y divide-slate-100">
          {results.data?.items.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="font-medium">{d.title} {d.displayName}</p>
                <p className="text-xs text-slate-500">{d.specialization} · NMC {d.licenseNumber}</p>
              </div>
              <Button size="sm" onClick={() => invite.mutate(d.id)} loading={invite.isPending && invite.variables === d.id}>Invite</Button>
            </li>
          ))}
          {results.data?.items.length === 0 && <li className="py-3 text-sm text-slate-600"><Search className="mr-1 inline h-4 w-4" aria-hidden="true" />No verified doctors match.</li>}
        </ul>
      </div>
    </Modal>
  );
}
