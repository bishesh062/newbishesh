/**
 * Medical specialisations offered at doctor registration and in the doctor search (stored in
 * MongoDB). Names cannot be renamed, because doctor profiles and symptom-checker suggestions
 * refer to them; retire one instead, and doctors who already have it keep it.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { Alert, Badge, Button, Card, DataTable, ErrorState, LoadingBlock, PageHeader, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useServerForm } from '../../hooks/useServerForm.js';
import { apiErrorMessage } from '../../services/api.js';
import { specializationsAdminApi } from '../../services/site.js';
import { applyServerErrors } from '../../utils/validation.js';

export default function AdminSpecializationsPage() {
  useDocumentTitle('Specialisations');
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['admin-specializations'], queryFn: specializationsAdminApi.list });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-specializations'] });
    queryClient.invalidateQueries({ queryKey: ['meta'] });
  };
  const update = useMutation({ mutationFn: ({ id, ...body }) => specializationsAdminApi.update(id, body), onSuccess: refresh });

  const active = (list.data ?? []).filter((s) => s.active);
  const move = (index, delta) => {
    const a = active[index];
    const b = active[index + delta];
    if (!a || !b) return;
    if (a.sortOrder === b.sortOrder) {
      // Same position (possible after manual numbering): nudge the moved row past its neighbour.
      update.mutate({ id: a.id, sortOrder: Math.max(0, b.sortOrder + delta) });
      return;
    }
    // Swap the two sort positions (two small updates; the list reloads after each).
    update.mutate({ id: a.id, sortOrder: b.sortOrder }, { onSuccess: () => update.mutate({ id: b.id, sortOrder: a.sortOrder }) });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Specialisations" description="Offered when doctors register and in the doctor search. Retire a specialisation to stop offering it; doctors who already have it keep it." />
      <AddForm onAdded={refresh} />
      {list.isPending && <LoadingBlock />}
      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {update.isError && <Alert tone="error">{apiErrorMessage(update.error)}</Alert>}
      {list.data && (
        <DataTable
          caption="Specialisations"
          rows={list.data}
          columns={[
            { key: 'name', header: 'Name', render: (s) => <span className="font-medium">{s.name}</span> },
            { key: 'doctors', header: 'Doctors', render: (s) => s.doctorCount },
            { key: 'status', header: 'Status', render: (s) => (s.active ? <Badge tone="green">Offered</Badge> : <Badge tone="slate">Retired</Badge>) },
            {
              key: 'actions',
              header: <span className="sr-only">Actions</span>,
              render: (s) => {
                const i = active.findIndex((x) => x.id === s.id);
                return (
                  <div className="flex flex-wrap justify-end gap-2">
                    {s.active && (
                      <>
                        <Button size="sm" variant="ghost" icon={ArrowUp} disabled={i <= 0 || update.isPending} onClick={() => move(i, -1)} aria-label={`Move ${s.name} up`} />
                        <Button size="sm" variant="ghost" icon={ArrowDown} disabled={i === active.length - 1 || update.isPending} onClick={() => move(i, 1)} aria-label={`Move ${s.name} down`} />
                      </>
                    )}
                    <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ id: s.id, active: !s.active })} aria-label={`${s.active ? 'Retire' : 'Offer again'}: ${s.name}`}>
                      {s.active ? 'Retire' : 'Offer again'}
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      )}
    </div>
  );
}

function AddForm({ onAdded }) {
  const { register, handleSubmit, setError, formState, reset } = useServerForm({ defaultValues: { name: '' } });
  const add = useMutation({
    mutationFn: (values) => specializationsAdminApi.create({ name: values.name }),
    onSuccess: () => {
      reset();
      onAdded();
    },
    onError: (err) => applyServerErrors(err, setError),
  });
  return (
    <Card title="Add a specialisation">
      <form onSubmit={handleSubmit((v) => add.mutate(v))} className="flex flex-wrap items-end gap-3" noValidate>
        <div className="min-w-64 flex-1">
          <TextField label="Name" required maxLength={80} {...register('name', { required: 'Enter a name' })} error={formState.errors.name?.message} />
        </div>
        <Button type="submit" icon={Plus} loading={add.isPending}>Add</Button>
      </form>
      {add.isError && !Object.keys(formState.errors).length && <Alert tone="error" className="mt-3">{apiErrorMessage(add.error)}</Alert>}
    </Card>
  );
}
