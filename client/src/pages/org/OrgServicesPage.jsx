import { useFieldArray } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Card, CheckboxField, ErrorState, LoadingBlock, PageHeader, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { orgApi } from '../../services/organizations.js';
import { applyServerErrors, errorAt } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

const HOSPITAL_TYPES = ['government', 'private', 'community', 'teaching', 'nonprofit', 'other'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }));

export default function OrgServicesPage() {
  useDocumentTitle('Departments & services');
  const { data: org, isPending, isError, error, refetch, orgId } = useOrganization();
  if (isPending) return <LoadingBlock />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;
  return <ServicesForm org={org} orgId={orgId} />;
}

function ServicesForm({ org, orgId }) {
  const queryClient = useQueryClient();
  const d = org.details ?? {};
  const [services, setServices] = useState(d.services ?? []);
  const [newService, setNewService] = useState('');
  const { register, control, handleSubmit, setError, formState } = useServerForm({
    defaultValues: {
      hospitalType: d.hospitalType ?? 'private',
      totalBeds: d.totalBeds ?? '',
      departments: (d.departments ?? []).map((x) => ({ name: x.name, description: x.description ?? '', phone: x.phone ?? '' })),
      emergency: { available: d.emergency?.available ?? false, is24x7: d.emergency?.is24x7 ?? false, phone: d.emergency?.phone ?? '', notes: d.emergency?.notes ?? '' },
    },
  });
  const departments = useFieldArray({ control, name: 'departments' });
  const mutation = useMutation({
    mutationFn: (body) => orgApi.updateHospitalDetails(orgId, body),
    onSuccess: (data) => queryClient.setQueryData(['organization', orgId], data),
  });
  const e = formState.errors;

  const addService = () => {
    const s = newService.trim();
    if (s && !services.includes(s)) setServices([...services, s]);
    setNewService('');
  };

  const onSubmit = (v) => {
    mutation.mutate(
      {
        hospitalType: v.hospitalType,
        ...(v.totalBeds !== '' ? { totalBeds: Number(v.totalBeds) } : {}),
        departments: v.departments.filter((x) => x.name.trim()).map((x) => ({ name: x.name, ...(x.description ? { description: x.description } : {}), ...(x.phone ? { phone: x.phone } : {}) })),
        services,
        emergency: { available: v.emergency.available, is24x7: v.emergency.is24x7, phone: v.emergency.phone || '', ...(v.emergency.notes ? { notes: v.emergency.notes } : {}) },
      },
      { onError: (err) => applyServerErrors(err, setError) },
    );
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mx-auto max-w-4xl space-y-6" noValidate>
      <PageHeader title="Departments & services" description="Shown on your public profile and used in hospital search." actions={<Button type="submit" loading={mutation.isPending}>Save</Button>} />
      {mutation.isSuccess && <Alert tone="success">Saved.</Alert>}
      {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}

      <Card title="Hospital">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Hospital type" options={HOSPITAL_TYPES} {...register('hospitalType')} />
          <TextField label="Total beds (static capacity, not live availability)" type="number" min="0" {...register('totalBeds')} error={e.totalBeds?.message} />
        </div>
      </Card>

      <Card title="Emergency service" description="Patients use this in emergencies. Keep it accurate; the platform never shows live bed availability.">
        <div className="grid gap-4 sm:grid-cols-2">
          <CheckboxField label="Emergency department available" {...register('emergency.available')} />
          <CheckboxField label="Emergency open 24/7" {...register('emergency.is24x7')} />
          <TextField label="Emergency phone" type="tel" {...register('emergency.phone')} error={errorAt(e, 'emergency.phone')} />
          <TextField label="Notes" placeholder="e.g. Ambulance service available" {...register('emergency.notes')} />
        </div>
        {d.emergency?.lastConfirmedAt && <p className="mt-3 text-xs text-slate-500">Last confirmed {formatDateTime(d.emergency.lastConfirmedAt)}</p>}
      </Card>

      <Card title="Services">
        <div className="flex flex-wrap gap-2">
          {services.map((s) => (
            <Badge key={s} tone="brand">
              {s}
              <button type="button" onClick={() => setServices(services.filter((x) => x !== s))} aria-label={`Remove ${s}`} className="ml-1 rounded hover:bg-brand-100">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          {services.length === 0 && <p className="text-sm text-slate-600">No services listed.</p>}
        </div>
        <div className="mt-3 flex gap-2">
          <TextField
            aria-label="New service"
            placeholder="e.g. X-ray, Dialysis, Maternity"
            value={newService}
            onChange={(ev) => setNewService(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') {
                ev.preventDefault();
                addService();
              }
            }}
          />
          <Button variant="secondary" icon={Plus} onClick={addService}>Add</Button>
        </div>
      </Card>

      <Card title="Departments" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => departments.append({ name: '', description: '', phone: '' })}>Add department</Button>}>
        {departments.fields.length === 0 && <p className="text-sm text-slate-600">No departments yet.</p>}
        <div className="space-y-3">
          {departments.fields.map((field, i) => (
            <div key={field.id} className="grid items-end gap-3 sm:grid-cols-[1fr_1.5fr_10rem_auto]">
              <TextField label="Name" {...register(`departments.${i}.name`)} error={errorAt(e, `departments.${i}.name`)} />
              <TextField label="Description" {...register(`departments.${i}.description`)} />
              <TextField label="Phone" type="tel" {...register(`departments.${i}.phone`)} error={errorAt(e, `departments.${i}.phone`)} />
              <Button variant="ghost" icon={Trash2} aria-label="Remove department" onClick={() => departments.remove(i)} />
            </div>
          ))}
        </div>
      </Card>
    </form>
  );
}
