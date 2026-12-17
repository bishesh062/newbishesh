import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { Alert, Badge, Button, CheckboxField, ConfirmDialog, DataTable, ErrorState, LoadingBlock, Modal, PageHeader, SelectField, StatusBadge, TextField } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { orgApi } from '../../services/organizations.js';
import { applyServerErrors } from '../../utils/validation.js';
import { formatDate, titleCase } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

const PERMISSION_LABELS = {
  'org.profile.manage': 'Manage organization profile',
  'org.staff.manage': 'Manage staff',
  'org.audit.view': 'View audit log',
  'hospital.departments.manage': 'Manage departments & services',
  'hospital.affiliations.manage': 'Manage doctor affiliations',
  'hospital.appointments.view': 'View appointments',
  'pharmacy.inventory.view': 'View inventory',
  'pharmacy.inventory.manage': 'Manage inventory & prices',
  'pharmacy.orders.view': 'View prescription orders',
  'pharmacy.orders.process': 'Process orders (quote, prepare)',
  'pharmacy.orders.dispense': 'Dispense (pharmacist)',
  'pharmacy.reports.view': 'View reports',
};

export default function OrgStaffPage() {
  useDocumentTitle('Staff');
  const { orgId, data: org } = useOrganization();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const staff = useQuery({ queryKey: ['org-staff', orgId], queryFn: () => orgApi.staff(orgId) });
  const remove = useMutation({
    mutationFn: (id) => orgApi.removeStaff(orgId, id),
    onSuccess: () => {
      setRemoving(null);
      queryClient.invalidateQueries({ queryKey: ['org-staff', orgId] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff"
        description="Invite colleagues by email. Each person signs in with their own account and gets only the permissions you choose."
        actions={<Button icon={UserPlus} onClick={() => setInviteOpen(true)}>Invite staff</Button>}
      />
      {staff.isPending && <LoadingBlock />}
      {staff.isError && <ErrorState error={staff.error} onRetry={staff.refetch} />}
      {staff.data && (
        <DataTable
          caption="Staff members"
          rows={staff.data}
          columns={[
            {
              key: 'person',
              header: 'Person',
              render: (m) => (
                <div>
                  <p className="font-medium">{m.user?.name ?? m.invitedEmail}</p>
                  <p className="text-xs text-slate-500">{m.user?.email ?? 'Invitation pending'}</p>
                </div>
              ),
            },
            { key: 'role', header: 'Role', render: (m) => <span>{m.roleLabel}{m.isOwner && <Badge tone="brand" className="ml-2">Owner</Badge>}</span> },
            { key: 'status', header: 'Status', render: (m) => <StatusBadge status={m.status} /> },
            { key: 'since', header: 'Since', render: (m) => formatDate(m.acceptedAt ?? m.invitedAt) },
            {
              key: 'actions',
              header: <span className="sr-only">Actions</span>,
              className: 'text-right',
              render: (m) =>
                !m.isOwner && m.user?.id !== user?.id ? (
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(m)}>Edit</Button>
                    <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving(m)}>{m.status === 'invited' ? 'Cancel' : 'Remove'}</Button>
                  </div>
                ) : null,
            },
          ]}
        />
      )}
      {inviteOpen && <MemberDialog orgId={orgId} orgType={org?.type} onClose={() => setInviteOpen(false)} />}
      {editing && <MemberDialog orgId={orgId} orgType={org?.type} member={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => remove.mutate(removing.id)}
        loading={remove.isPending}
        title={removing?.status === 'invited' ? 'Cancel invitation?' : 'Remove staff member?'}
        message={`${removing?.user?.name ?? removing?.invitedEmail} will lose access to this organization immediately.`}
        confirmLabel="Remove"
      >
        {remove.isError && <Alert tone="error" className="mt-3">{apiErrorMessage(remove.error)}</Alert>}
      </ConfirmDialog>
    </div>
  );
}

function MemberDialog({ orgId, orgType, member, onClose }) {
  const { data: meta } = useMeta();
  const queryClient = useQueryClient();
  const roles = meta?.membershipRoles?.[orgType] ?? [];
  const allPermissions = meta?.orgPermissions?.[orgType] ?? [];
  const { register, handleSubmit, control, setValue, setError, formState } = useServerForm({
    defaultValues: { email: '', role: member?.role ?? 'staff', permissions: member?.permissions ?? roles.find((r) => r.key === 'staff')?.permissions ?? [], title: member?.title ?? '' },
  });
  const role = useWatch({ control, name: 'role' });
  const mutation = useMutation({
    mutationFn: (body) => (member ? orgApi.updateStaff(orgId, member.id, body) : orgApi.invite(orgId, body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-staff', orgId] });
      onClose();
    },
  });

  const onSubmit = (values) => {
    const body = { role: values.role, title: values.title || undefined };
    if (values.role !== 'org_admin') body.permissions = values.permissions;
    if (!member) body.email = values.email;
    mutation.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={member ? `Edit ${member.user?.name ?? member.invitedEmail}` : 'Invite a staff member'}
      description={member ? undefined : 'They will receive an email. They must sign in with this email address and verify it to accept.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit(onSubmit)} loading={mutation.isPending}>{member ? 'Save' : 'Send invitation'}</Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {mutation.isError && !formState.errors.email && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
        {!member && <TextField label="Email" type="email" required {...register('email', { required: 'Enter an email address' })} error={formState.errors.email?.message} />}
        <SelectField
          label="Role"
          options={roles.map((r) => ({ value: r.key, label: r.label }))}
          {...register('role', { onChange: (ev) => setValue('permissions', roles.find((r) => r.key === ev.target.value)?.permissions ?? []) })}
        />
        <TextField label="Job title (optional)" placeholder="e.g. Front desk" {...register('title')} />
        {role === 'org_admin' ? (
          <Alert tone="info">Administrators have every permission for this organization.</Alert>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Permissions</legend>
            {allPermissions.map((p) => (
              <CheckboxField key={p} label={PERMISSION_LABELS[p] ?? titleCase(p)} value={p} {...register('permissions')} />
            ))}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}
