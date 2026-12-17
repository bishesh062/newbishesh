/**
 * The medicine reference database. An entry identifies a medicine (generic name, strength, form,
 * brands, whether a prescription is needed); it holds no doses or treatment advice. Pharmacies can
 * stock, and the public can search, only published entries, and publishing needs a cited source.
 * Pharmacies' suggestions arrive here as drafts for an administrator to check.
 */
import { useState } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pill, Plus, Store, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, CheckboxField, DataTable, ErrorState, EmptyState, LoadingBlock, Modal, PageHeader, Pagination, SelectField, StatusBadge, Tabs, TextAreaField, TextField } from '../../components/ui/index.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage, apiFieldErrors } from '../../services/api.js';
import { adminMedicinesApi, MEDICINE_FORMS, MEDICINE_ROUTES } from '../../services/pharmacy.js';
import { formatDate, titleCase } from '../../utils/format.js';
import { errorAt } from '../../utils/validation.js';
import { MedicineBadges } from '../care/MedicineSearchPage.jsx';

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'published', label: 'Published' },
  { key: 'archived', label: 'Archived' },
];
const STATUS_HELP = {
  draft: 'Draft — not shown to the public; pharmacies cannot stock it.',
  published: 'Published — searchable by everyone; pharmacies can stock it. Needs at least one source.',
  archived: 'Archived — hidden from search and from pharmacy stock listings.',
};
const MAX_SOURCES = 10;
const toDateValue = (v) => (v ? String(v).slice(0, 10) : '');
const option = (v) => ({ value: v, label: titleCase(v) });

export default function AdminMedicinesPage() {
  useDocumentTitle('Medicine database');
  const [status, setStatus] = useState('all');
  const [suggested, setSuggested] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // medicine | 'new' | null
  const search = useDebounce(q.trim());
  const params = { q: search || undefined, status: status === 'all' ? undefined : status, suggested: suggested ? 'true' : undefined, page };
  const query = useQuery({ queryKey: ['admin-medicines', params], queryFn: () => adminMedicinesApi.list(params), placeholderData: keepPreviousData });

  const columns = [
    {
      key: 'name',
      header: 'Medicine',
      render: (m) => (
        <div className="min-w-48">
          <p className="font-medium text-slate-900">{m.name}</p>
          {m.brandNames.length > 0 && <p className="text-xs text-slate-600">Brands: {m.brandNames.join(', ')}</p>}
          {m.category && <p className="text-xs text-slate-500">{m.category}</p>}
        </div>
      ),
    },
    { key: 'type', header: 'Supply', render: (m) => <MedicineBadges m={m} /> },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <div>
          <StatusBadge status={m.status} />
          {m.publishedAt && <p className="mt-0.5 text-xs text-slate-500">since {formatDate(m.publishedAt)}</p>}
        </div>
      ),
    },
    {
      key: 'sources',
      header: 'Sources',
      render: (m) => (m.sources.length ? `${m.sources.length}` : <Badge tone="amber">None</Badge>),
    },
    {
      key: 'suggested',
      header: 'Suggested by',
      render: (m) =>
        m.suggestedBy ? (
          <div className="max-w-56 text-xs">
            <p className="flex items-center gap-1 font-medium text-slate-800"><Store className="h-3.5 w-3.5" aria-hidden="true" />{m.suggestedBy.organizationName ?? 'A pharmacy'}</p>
            {m.suggestedBy.at && <p className="text-slate-500">{formatDate(m.suggestedBy.at)}</p>}
            {m.suggestedBy.note && <p className="mt-0.5 text-slate-600">“{m.suggestedBy.note}”</p>}
          </div>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    { key: 'updated', header: 'Updated', render: (m) => formatDate(m.updatedAt) },
    { key: 'actions', header: <span className="sr-only">Actions</span>, render: (m) => <Button size="sm" variant="secondary" onClick={() => setEditing(m)}>{m.status === 'draft' ? 'Review' : 'Edit'}</Button> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medicine database"
        description="Reference entries that patients can search and pharmacies can stock. Check every entry against the source you cite before publishing it."
        actions={<Button icon={Plus} onClick={() => setEditing('new')}>Add medicine</Button>}
      />
      <Alert tone="info">Entries identify a medicine only. Do not add doses, indications or treatment advice: the platform does not give dosing guidance.</Alert>

      <div>
        <Tabs tabs={STATUS_TABS} value={status} onChange={(s) => { setStatus(s); setPage(1); }} label="Medicine status" />
        <div className="flex flex-wrap items-end gap-4">
          <TextField label="Search by generic name, brand or category" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="w-full max-w-md" />
          <CheckboxField label="Suggested by pharmacies only" checked={suggested} onChange={(e) => { setSuggested(e.target.checked); setPage(1); }} className="pb-2" />
        </div>
      </div>

      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <div className={query.isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <DataTable
            caption="Medicines"
            columns={columns}
            rows={query.data.items}
            empty={<EmptyState icon={Pill} title={search || status !== 'all' || suggested ? 'No medicines match these filters' : 'No medicines yet'} description={search || status !== 'all' || suggested ? undefined : 'Add a medicine, or wait for pharmacies to suggest the ones they stock.'} />}
          />
          <Pagination meta={query.data.meta} onPageChange={setPage} />
        </div>
      )}
      {editing && <MedicineDialog medicine={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function MedicineDialog({ medicine: m, onClose }) {
  const queryClient = useQueryClient();
  const { register, handleSubmit, control, setError, setValue, formState } = useServerForm({
    defaultValues: {
      genericName: m?.genericName ?? '',
      strength: m?.strength ?? '',
      form: m?.form ?? 'tablet',
      route: m?.route ?? 'oral',
      category: m?.category ?? '',
      brandNames: m?.brandNames?.join(', ') ?? '',
      description: m?.description ?? '',
      requiresPrescription: m?.requiresPrescription ?? true,
      controlled: m?.controlled ?? false,
      status: m?.status ?? 'draft',
      sources: (m?.sources ?? []).map((s) => ({ name: s.name, url: s.url ?? '', publishedOrReviewedAt: toDateValue(s.publishedOrReviewedAt), accessedAt: toDateValue(s.accessedAt) })),
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'sources' });
  const [controlled, status] = useWatch({ control, name: ['controlled', 'status'] });
  const save = useMutation({
    mutationFn: (body) => (m ? adminMedicinesApi.update(m.id, body) : adminMedicinesApi.create(body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-medicines'] });
      onClose();
    },
  });
  const e = formState.errors;
  // Kept outside react-hook-form: an error on a path with no input of its own (the list of
  // sources, or one brand of the comma-separated list) would never clear and would block saving.
  const [sourcesError, setSourcesError] = useState(null);
  const onServerError = (err) => {
    for (const [path, message] of Object.entries(apiFieldErrors(err))) {
      if (path === 'sources') setSourcesError(message);
      else setError(path.startsWith('brandNames') ? 'brandNames' : path, { type: 'server', message });
    }
  };

  const submit = (v) => {
    if (v.status === 'published' && v.sources.length === 0) {
      setSourcesError('Add at least one source before publishing.');
      return;
    }
    setSourcesError(null);
    const body = {
      genericName: v.genericName,
      strength: v.strength,
      form: v.form,
      route: v.route,
      category: v.category,
      brandNames: [...new Set(v.brandNames.split(',').map((b) => b.trim()).filter(Boolean))],
      description: v.description,
      requiresPrescription: v.controlled ? true : Boolean(v.requiresPrescription),
      controlled: v.controlled,
      sources: v.sources,
      status: v.status,
    };
    save.mutate(body, { onError: onServerError });
  };

  const statuses = m ? ['draft', 'published', 'archived'] : ['draft', 'published'];
  return (
    <Modal open onClose={onClose} title={m ? `Edit ${m.name}` : 'Add a medicine'} size="lg">
      <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
        {m?.suggestedBy && (
          <Alert tone="info">
            Suggested by {m.suggestedBy.organizationName ?? 'a pharmacy'}{m.suggestedBy.at ? ` on ${formatDate(m.suggestedBy.at)}` : ''}.
            {m.suggestedBy.note ? ` Their note: “${m.suggestedBy.note}”` : ''} Check the details against a reliable source before publishing.
          </Alert>
        )}
        {m?.status === 'published' && <Alert tone="warning">This entry is live. Changes show immediately to patients and in every pharmacy that stocks it.</Alert>}

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Generic name" required {...register('genericName', { required: 'Generic name is required' })} error={e.genericName?.message} />
          <TextField label="Strength" hint="e.g. 500 mg, 125 mg/5 ml" {...register('strength')} error={e.strength?.message} />
          <SelectField label="Form" options={MEDICINE_FORMS.map(option)} {...register('form')} error={e.form?.message} />
          <SelectField label="Route" options={MEDICINE_ROUTES.map(option)} {...register('route')} error={e.route?.message} />
          <TextField label="Category" hint="e.g. Analgesic, Antibiotic" {...register('category')} error={e.category?.message} />
          <TextField label="Brand names (comma separated)" {...register('brandNames')} error={e.brandNames?.message} />
        </div>
        <TextAreaField label="Description" hint="What the medicine is, in plain words. No doses or treatment advice." rows={3} maxLength={2000} {...register('description')} error={e.description?.message} />
        <div className="flex flex-wrap gap-6">
          <CheckboxField label="Controlled medicine" hint="Never orderable online; dispensed only at the pharmacy." {...register('controlled', { onChange: (ev) => ev.target.checked && setValue('requiresPrescription', true) })} />
          <CheckboxField label="Prescription needed" hint={controlled ? 'Always needed for controlled medicines.' : undefined} disabled={controlled} {...register('requiresPrescription')} />
        </div>

        <fieldset className="space-y-3 rounded-md border border-slate-200 p-4">
          <legend className="px-1 text-sm font-semibold text-slate-900">Sources</legend>
          <p className="text-sm text-slate-600">The references you checked this entry against, such as a national formulary or a drug regulator’s register. Patients see these.</p>
          {fields.map((f, i) => (
            <div key={f.id} className="grid gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
              <TextField label="Source name" required {...register(`sources.${i}.name`, { required: 'Name the source' })} error={errorAt(e, `sources.${i}.name`)} />
              <TextField label="Link" type="url" placeholder="https://" {...register(`sources.${i}.url`)} error={errorAt(e, `sources.${i}.url`)} />
              <TextField label="Published or reviewed on" type="date" {...register(`sources.${i}.publishedOrReviewedAt`)} error={errorAt(e, `sources.${i}.publishedOrReviewedAt`)} />
              <TextField label="You checked it on" type="date" {...register(`sources.${i}.accessedAt`)} error={errorAt(e, `sources.${i}.accessedAt`)} />
              <div className="sm:col-span-2">
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(i)}>Remove source</Button>
              </div>
            </div>
          ))}
          {sourcesError && <p role="alert" className="text-sm text-red-700">{sourcesError}</p>}
          {fields.length < MAX_SOURCES && (
            <Button size="sm" variant="secondary" icon={Plus} onClick={() => append({ name: '', url: '', publishedOrReviewedAt: '', accessedAt: '' })}>Add source</Button>
          )}
        </fieldset>

        <SelectField label="Status" options={statuses.map(option)} hint={STATUS_HELP[status]} {...register('status')} error={e.status?.message} />

        {save.isError && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
