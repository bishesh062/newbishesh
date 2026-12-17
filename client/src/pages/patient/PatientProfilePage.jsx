/**
 * The patient's own medical profile: basic details and the lists doctors see once the
 * patient grants them access (allergies, conditions, medicines, history, emergency contacts).
 */
import { useFieldArray, useWatch } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Card, ErrorState, LoadingBlock, PageHeader, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { patientsApi } from '../../services/patients.js';
import { toDateInputValue } from '../../utils/format.js';
import { applyServerErrors, errorAt } from '../../utils/validation.js';

const SEX = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((v) => ({ value: v, label: v })).concat({ value: 'unknown', label: "Don't know" });

const LISTS = [
  {
    path: 'allergies',
    field: 'allergies',
    title: 'Allergies',
    description: 'Medicines, foods or other substances you react to. Doctors check this before prescribing.',
    addLabel: 'Add allergy',
    columns: [
      { name: 'substance', label: 'Substance', required: true },
      { name: 'reaction', label: 'Reaction' },
      { name: 'severity', label: 'Severity', type: 'select', options: ['mild', 'moderate', 'severe', 'unknown'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })), default: 'unknown' },
    ],
  },
  {
    path: 'conditions',
    field: 'conditions',
    title: 'Health conditions',
    description: 'Long-term or past conditions, e.g. diabetes, asthma, hypertension.',
    addLabel: 'Add condition',
    columns: [
      { name: 'name', label: 'Condition', required: true },
      { name: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'managed', label: 'Managed' }, { value: 'resolved', label: 'Resolved' }], default: 'active' },
      { name: 'since', label: 'Since', type: 'date' },
      { name: 'notes', label: 'Notes' },
    ],
  },
  {
    path: 'medications',
    field: 'currentMedications',
    title: 'Current medicines',
    description: 'Medicines you take now, including ones bought without a prescription.',
    addLabel: 'Add medicine',
    columns: [
      { name: 'name', label: 'Medicine', required: true },
      { name: 'dose', label: 'Dose' },
      { name: 'frequency', label: 'How often' },
      { name: 'startedOn', label: 'Started', type: 'date' },
    ],
  },
  {
    path: 'history',
    field: 'pastHistory',
    title: 'Past history',
    description: 'Surgeries, hospital stays and vaccinations.',
    addLabel: 'Add entry',
    columns: [
      { name: 'type', label: 'Type', type: 'select', options: [{ value: 'surgery', label: 'Surgery' }, { value: 'hospitalization', label: 'Hospital stay' }, { value: 'vaccination', label: 'Vaccination' }, { value: 'other', label: 'Other' }], default: 'other' },
      { name: 'description', label: 'Description', required: true },
      { name: 'date', label: 'Date', type: 'date' },
    ],
  },
  {
    path: 'emergency-contacts',
    field: 'emergencyContacts',
    title: 'Emergency contacts',
    description: 'Up to five people to contact in an emergency.',
    addLabel: 'Add contact',
    max: 5,
    columns: [
      { name: 'name', label: 'Name', required: true },
      { name: 'relationship', label: 'Relationship' },
      { name: 'phone', label: 'Phone', type: 'tel', required: true },
    ],
  },
];

export default function PatientProfilePage() {
  useDocumentTitle('Medical profile');
  const query = useQuery({ queryKey: ['patient-profile'], queryFn: patientsApi.profile });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const profile = query.data;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Medical profile" description="Only you can see this. Doctors see it only when you grant them access, and every access is logged." />
      <BasicDetails profile={profile} />
      {LISTS.map((list) => (
        <ListSection key={list.path} list={list} items={profile[list.field]} />
      ))}
    </div>
  );
}

function BasicDetails({ profile }) {
  const queryClient = useQueryClient();
  const { data: meta } = useMeta();
  const a = profile.address ?? {};
  const { register, handleSubmit, setError, setValue, control, formState } = useServerForm({
    defaultValues: {
      dateOfBirth: profile.dateOfBirth ? toDateInputValue(profile.dateOfBirth) : '',
      sex: profile.sex ?? '',
      bloodGroup: profile.bloodGroup ?? 'unknown',
      address: { province: a.province ?? '', district: a.district ?? '', municipality: a.municipality ?? '', ward: a.ward ?? '', locality: a.locality ?? '', line1: a.line1 ?? '' },
    },
  });
  const province = useWatch({ control, name: 'address.province' });
  const mutation = useMutation({
    mutationFn: patientsApi.updateProfile,
    onSuccess: (data) => queryClient.setQueryData(['patient-profile'], data),
  });
  const e = formState.errors;
  const onSubmit = (v) => {
    const body = { bloodGroup: v.bloodGroup, address: { ...v.address, province: v.address.province || undefined } };
    if (v.dateOfBirth) body.dateOfBirth = v.dateOfBirth;
    if (v.sex) body.sex = v.sex;
    if (!body.address.province) delete body.address.province;
    mutation.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };
  return (
    <Card title="Basic details">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {mutation.isSuccess && <Alert tone="success">Saved.</Alert>}
        {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Date of birth" type="date" max={toDateInputValue()} {...register('dateOfBirth')} error={e.dateOfBirth?.message} hint={profile.age != null ? `Age ${profile.age}` : undefined} />
          <SelectField label="Sex" options={SEX} placeholder="Choose…" {...register('sex')} error={e.sex?.message} />
          <SelectField label="Blood group" options={BLOOD_GROUPS} {...register('bloodGroup')} error={e.bloodGroup?.message} />
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold">Address</legend>
          <SelectField label="Province" options={Object.keys(meta?.provinces ?? {})} placeholder="Choose…" {...register('address.province', { onChange: () => setValue('address.district', '') })} error={errorAt(e, 'address.province')} />
          <SelectField label="District" options={meta?.provinces?.[province] ?? []} placeholder="Choose…" {...register('address.district')} error={errorAt(e, 'address.district')} />
          <TextField label="Municipality" {...register('address.municipality')} error={errorAt(e, 'address.municipality')} />
          <TextField label="Ward" {...register('address.ward')} error={errorAt(e, 'address.ward')} />
          <TextField label="Tole / locality" {...register('address.locality')} error={errorAt(e, 'address.locality')} />
          <TextField label="Street / house" {...register('address.line1')} error={errorAt(e, 'address.line1')} />
        </fieldset>
        <div className="flex justify-end">
          <Button type="submit" loading={mutation.isPending}>Save details</Button>
        </div>
      </form>
    </Card>
  );
}

function toFormItem(list, item = {}) {
  return Object.fromEntries(
    list.columns.map((c) => {
      const v = item[c.name];
      if (c.type === 'date') return [c.name, v ? toDateInputValue(v) : ''];
      return [c.name, v ?? c.default ?? ''];
    }),
  );
}

function ListSection({ list, items }) {
  const queryClient = useQueryClient();
  const { register, control, handleSubmit, setError, reset, formState } = useServerForm({ defaultValues: { items: items.map((i) => toFormItem(list, i)) } });
  const rows = useFieldArray({ control, name: 'items' });
  const mutation = useMutation({
    mutationFn: (payload) => patientsApi.replaceList(list.path, payload),
    onSuccess: (data) => {
      queryClient.setQueryData(['patient-profile'], data);
      reset({ items: data[list.field].map((i) => toFormItem(list, i)) });
    },
  });
  const e = formState.errors;
  const onSubmit = (v) => {
    const payload = v.items.map((row) => Object.fromEntries(Object.entries(row).filter(([, val]) => val !== '' && val != null)));
    mutation.mutate(payload, {
      onError: (err) => applyServerErrors(err, (path, error) => setError(`items.${path}`, error)),
    });
  };
  const atMax = list.max && rows.fields.length >= list.max;
  return (
    <Card
      title={list.title}
      description={list.description}
      actions={<Button size="sm" variant="secondary" icon={Plus} disabled={atMax} onClick={() => rows.append(toFormItem(list))}>{list.addLabel}</Button>}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
        {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
        {rows.fields.length === 0 && <p className="text-sm text-slate-600">Nothing recorded.</p>}
        {rows.fields.map((row, i) => (
          <div key={row.id} className="grid items-end gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-[repeat(var(--cols),minmax(0,1fr))_auto]" style={{ '--cols': list.columns.length }}>
            {list.columns.map((c) =>
              c.type === 'select' ? (
                <SelectField key={c.name} label={c.label} options={c.options} {...register(`items.${i}.${c.name}`)} error={errorAt(e, `items.${i}.${c.name}`)} />
              ) : (
                <TextField
                  key={c.name}
                  label={c.label}
                  type={c.type ?? 'text'}
                  required={c.required}
                  max={c.type === 'date' ? toDateInputValue() : undefined}
                  {...register(`items.${i}.${c.name}`, c.required ? { required: `${c.label} is required` } : undefined)}
                  error={errorAt(e, `items.${i}.${c.name}`)}
                />
              ),
            )}
            <Button variant="ghost" icon={Trash2} aria-label={`Remove ${list.title.toLowerCase()} entry ${i + 1}`} onClick={() => rows.remove(i)} />
          </div>
        ))}
        {(rows.fields.length > 0 || formState.isDirty) && (
          <div className="flex items-center justify-end gap-3">
            {mutation.isSuccess && !formState.isDirty && <span className="text-sm text-emerald-700">Saved</span>}
            <Button type="submit" loading={mutation.isPending} disabled={!formState.isDirty}>Save {list.title.toLowerCase()}</Button>
          </div>
        )}
      </form>
    </Card>
  );
}
