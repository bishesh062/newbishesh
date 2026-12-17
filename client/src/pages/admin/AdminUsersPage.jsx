import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { Alert, Badge, Button, DataTable, DemoBadge, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, Pagination, SelectField, StatusBadge, TextAreaField, TextField } from '../../components/ui/index.js';
import { adminApi, cleanParams } from '../../services/admin.js';
import { apiErrorMessage } from '../../services/api.js';
import { formatDate, formatRelative, titleCase } from '../../utils/format.js';

const ROLE_OPTIONS = [{ value: '', label: 'All roles' }, ...['patient', 'doctor', 'super_admin'].map((r) => ({ value: r, label: titleCase(r) }))];
const STATUS_OPTIONS = [{ value: '', label: 'All statuses' }, ...['active', 'suspended', 'deactivated'].map((s) => ({ value: s, label: titleCase(s) }))];

export default function AdminUsersPage() {
  useDocumentTitle('Users');
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const debouncedQ = useDebounce(q);
  const query = useQuery({
    queryKey: ['admin-users', debouncedQ, role, status, page],
    queryFn: () => adminApi.users(cleanParams({ q: debouncedQ, role, status, page })),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Users" description="Account administration. Medical information is not visible here." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextField label="Search name or email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <SelectField label="Role" options={ROLE_OPTIONS} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} />
        <SelectField label="Status" options={STATUS_OPTIONS} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <DataTable
            caption="Users"
            rows={query.data.items}
            columns={[
              { key: 'name', header: 'Name', render: (u) => <div><p className="font-medium">{u.name} <DemoBadge show={u.isDemoData} /></p><p className="text-xs text-slate-500">{u.email}{u.emailVerified ? '' : ' · email unverified'}</p></div> },
              { key: 'roles', header: 'Roles', render: (u) => <div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r}>{titleCase(r)}</Badge>)}{u.organizationCount > 0 && <Badge tone="blue">{u.organizationCount} org</Badge>}</div> },
              { key: 'status', header: 'Status', render: (u) => <StatusBadge status={u.status === 'deactivated' ? 'cancelled' : u.status} label={titleCase(u.status)} /> },
              { key: 'joined', header: 'Joined', render: (u) => formatDate(u.createdAt) },
              { key: 'login', header: 'Last sign-in', render: (u) => (u.lastLoginAt ? formatRelative(u.lastLoginAt) : 'Never') },
              {
                key: 'actions',
                header: <span className="sr-only">Actions</span>,
                className: 'text-right',
                render: (u) => (u.id === me?.id || u.roles.includes('super_admin') ? null : <Button size="sm" variant="secondary" onClick={() => setEditing(u)}>Change status</Button>),
              },
            ]}
          />
        ) : (
          <EmptyState icon={Users} title="No users match" />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
      {editing && <StatusDialog user={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function StatusDialog({ user, onClose }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState(user.status);
  const [reason, setReason] = useState('');
  const mutation = useMutation({
    mutationFn: () => adminApi.setUserStatus(user.id, { status, ...(reason.trim() ? { reason: reason.trim() } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Account status: ${user.name}`}
      description="Suspending or deactivating signs the user out of every device immediately."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={status === 'active' ? 'primary' : 'danger'} loading={mutation.isPending} disabled={status === user.status} onClick={() => mutation.mutate()}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
        <SelectField label="Status" options={STATUS_OPTIONS.slice(1)} value={status} onChange={(e) => setStatus(e.target.value)} />
        <TextAreaField label="Reason (recorded in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </div>
    </Modal>
  );
}
