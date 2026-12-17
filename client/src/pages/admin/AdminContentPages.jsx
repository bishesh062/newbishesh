/**
 * Health information administration.
 *
 * Workflow: write a draft (with sources, warnings and when to get help) -> record a licensed
 * clinician's review of that exact text -> confirm the publishing checklist -> publish. Published
 * versions are never edited: a change starts a new version that needs its own review. The server
 * enforces every step; this page explains what is still missing.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useFieldArray } from 'react-hook-form';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CheckCircle2, CircleAlert, Eye, FilePlus2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Alert, Badge, Button, Card, CheckboxField, ConfirmDialog, DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, StatusBadge, Tabs, TextAreaField, TextField } from '../../components/ui/index.js';
import { ArticleView } from '../../components/content/ArticleView.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { useServerForm } from '../../hooks/useServerForm.js';
import { apiErrorMessage } from '../../services/api.js';
import { ARTICLE_STATUS, contentAdminApi } from '../../services/content.js';
import { formatDate, formatDateTime, toDateInputValue } from '../../utils/format.js';
import { errorAt } from '../../utils/validation.js';

const day = (iso) => (iso ? formatDate(`${iso}T12:00:00Z`) : '—');
const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'published', label: 'Published' },
  { key: 'archived', label: 'Withdrawn' },
];

function ReviewState({ review }) {
  if (!review) return <Badge tone="amber" icon={CircleAlert}>Not reviewed</Badge>;
  if (!review.current) return <Badge tone="amber" icon={CircleAlert}>Review out of date</Badge>;
  if (review.outcome !== 'approved') return <Badge tone="red" icon={CircleAlert}>Changes requested</Badge>;
  return <Badge tone="green" icon={CheckCircle2}>Approved {day(review.reviewedOn)}</Badge>;
}

// ----- List -----

export function AdminContentListPage() {
  useDocumentTitle('Health information');
  const meta = useMeta();
  const [status, setStatus] = useState('all');
  const [topic, setTopic] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounce(q.trim());
  const params = { status: status === 'all' ? undefined : status, topic: topic || undefined, q: search || undefined, page };
  const query = useQuery({ queryKey: ['admin-content', 'list', params], queryFn: () => contentAdminApi.list(params), placeholderData: keepPreviousData });

  return (
    <div>
      <PageHeader
        title="Health information"
        description="Articles are published only after a licensed clinician has reviewed the exact text, with sources and warnings."
        actions={<Button to="/admin/content/new" icon={FilePlus2}>New article</Button>}
      />
      <Tabs tabs={STATUS_TABS} value={status} onChange={(s) => { setStatus(s); setPage(1); }} label="Article status" />
      <div className="mb-4 flex flex-wrap gap-3">
        <TextField label="Search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Title or address" className="w-64" />
        <SelectField label="Topic" placeholder="All topics" value={topic} onChange={(e) => { setTopic(e.target.value); setPage(1); }} options={(meta.data?.healthTopics ?? []).map((t) => ({ value: t.key, label: t.label }))} className="w-64" />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <div className={query.isPlaceholderData ? 'opacity-60' : undefined}>
          <DataTable
            caption="Health information articles"
            rows={query.data.items}
            empty={<EmptyState icon={BookOpen} title="No articles" description="Write the first article. It stays a draft until a clinician has reviewed it." action={<Button to="/admin/content/new">New article</Button>} />}
            columns={[
              { key: 'title', header: 'Article', render: (a) => <><Link to={`/admin/content/${a.id}`} className="font-medium text-brand-700 hover:underline">{a.title}</Link><span className="block text-xs text-slate-500">/health/{a.slug}</span></> },
              { key: 'topic', header: 'Topic', render: (a) => a.topicLabel },
              { key: 'status', header: 'Status', render: (a) => <><StatusBadge status={a.status} label={ARTICLE_STATUS[a.status]} /><span className="mt-0.5 block text-xs text-slate-500">Version {a.version}</span></> },
              { key: 'review', header: 'Clinical review', render: (a) => <ReviewState review={a.review} /> },
              { key: 'verified', header: 'Checked against sources', render: (a) => day(a.lastVerifiedOn) },
              { key: 'updated', header: 'Last change', render: (a) => formatDateTime(a.updatedAt) },
            ]}
          />
          <Pagination meta={query.data.meta} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}

// ----- Editor -----

const EMPTY = {
  slug: '',
  language: 'en',
  title: '',
  summary: '',
  topic: '',
  tagsText: '',
  audience: ['general'],
  sections: [{ heading: '', body: '' }],
  warnings: [{ value: '' }],
  seekCare: [{ value: '' }],
  sources: [{ name: '', url: '', reference: '', date: '', dateType: 'published' }],
  lastVerifiedOn: '',
};

function toForm(a) {
  if (!a) return EMPTY;
  return {
    slug: a.slug,
    language: a.language,
    title: a.title,
    summary: a.summary,
    topic: a.topic,
    tagsText: a.tags.join(', '),
    audience: a.audience.map((x) => x.key),
    sections: a.sections.map((s) => ({ heading: s.heading ?? '', body: s.body })),
    warnings: (a.warnings.length ? a.warnings : ['']).map((value) => ({ value })),
    seekCare: (a.seekCare.length ? a.seekCare : ['']).map((value) => ({ value })),
    sources: (a.sources.length ? a.sources : [EMPTY.sources[0]]).map((s) => ({ name: s.name ?? '', url: s.url ?? '', reference: s.reference ?? '', date: s.date ?? '', dateType: s.dateType ?? 'published' })),
    lastVerifiedOn: a.lastVerifiedOn ?? '',
  };
}

function toBody(v) {
  const lines = (rows) => rows.map((r) => r.value.trim()).filter(Boolean);
  return {
    slug: v.slug.trim(),
    language: v.language,
    title: v.title,
    summary: v.summary,
    topic: v.topic,
    tags: v.tagsText.split(',').map((t) => t.trim()).filter(Boolean),
    audience: Array.isArray(v.audience) ? v.audience : [v.audience].filter(Boolean),
    sections: v.sections.map((s) => ({ heading: s.heading.trim() || undefined, body: s.body })),
    warnings: lines(v.warnings),
    seekCare: lines(v.seekCare),
    sources: v.sources
      .filter((s) => s.name.trim() || s.url.trim() || s.reference.trim())
      .map((s) => ({ name: s.name, url: s.url.trim() || undefined, reference: s.reference.trim() || undefined, date: s.date || undefined, dateType: s.dateType })),
    lastVerifiedOn: v.lastVerifiedOn || undefined,
  };
}

/** Server paths -> form paths ("warnings.0" is edited as "warnings.0.value"). */
function formPath(path) {
  if (/^(warnings|seekCare)\.\d+$/.test(path)) return `${path}.value`;
  if (path.startsWith('tags')) return 'tagsText';
  return path;
}

function LineList({ name, label, hint, control, register, errors, addLabel }) {
  const list = useFieldArray({ control, name });
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-800">{label}</legend>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      {list.fields.map((f, i) => (
        <div key={f.id} className="flex items-start gap-2">
          <TextField label={`${label}, item ${i + 1}`} className="flex-1 [&_label]:sr-only" error={errorAt(errors, `${name}.${i}.value`)} {...register(`${name}.${i}.value`)} />
          <Button variant="secondary" size="sm" icon={X} aria-label={`Remove ${label.toLowerCase()} item ${i + 1}`} onClick={() => list.remove(i)} />
        </div>
      ))}
      <Button variant="secondary" size="sm" icon={Plus} onClick={() => list.append({ value: '' })}>{addLabel}</Button>
      {errorAt(errors, name) && <p className="text-xs font-medium text-red-700" role="alert">{errorAt(errors, name)}</p>}
    </fieldset>
  );
}

function ArticleForm({ article, onSaved }) {
  const queryClient = useQueryClient();
  const meta = useMeta();
  const { register, handleSubmit, control, setError, formState, reset } = useServerForm({ defaultValues: toForm(article) });
  const sections = useFieldArray({ control, name: 'sections' });
  const sources = useFieldArray({ control, name: 'sources' });
  const errors = formState.errors;
  const save = useMutation({
    mutationFn: (body) => (article ? contentAdminApi.update(article.id, body) : contentAdminApi.create(body)),
    onSuccess: (saved) => {
      queryClient.setQueryData(['admin-content', saved.id], saved);
      queryClient.invalidateQueries({ queryKey: ['admin-content', 'list'] });
      reset(toForm(saved));
      onSaved?.(saved);
    },
    onError: (err) => {
      for (const d of err?.response?.data?.error?.details ?? []) setError(formPath(d.path), { type: 'server', message: d.message });
    },
  });
  const topics = meta.data?.healthTopics ?? [];

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(toBody(v)))} className="space-y-6" noValidate>
      <Card title="About the article">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Title" required className="sm:col-span-2" error={errors.title?.message} {...register('title')} />
          <TextAreaField label="Summary" required rows={2} className="sm:col-span-2" hint="One or two sentences shown in lists and at the top of the article." error={errors.summary?.message} {...register('summary')} />
          <SelectField label="Topic" required placeholder="Choose a topic" options={topics.map((t) => ({ value: t.key, label: t.label }))} error={errors.topic?.message} {...register('topic')} />
          <TextField label="Web address" required hint="Lowercase words with hyphens, e.g. safe-drinking-water" error={errors.slug?.message} {...register('slug')} />
          <SelectField label="Language" options={[{ value: 'en', label: 'English' }, { value: 'ne', label: 'नेपाली (Nepali)' }]} {...register('language')} />
          <TextField label="Search tags" hint="Separated by commas, e.g. water, diarrhoea" error={errors.tagsText?.message} {...register('tagsText')} />
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium text-slate-800">Written for</legend>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
              {(meta.data?.healthAudiences ?? []).map((a) => (
                <label key={a.key} className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" value={a.key} className="h-4 w-4 rounded border-slate-300 text-brand-700" {...register('audience')} />
                  {a.label}
                </label>
              ))}
            </div>
            {errors.audience?.message && <p className="mt-1 text-xs font-medium text-red-700" role="alert">{errors.audience.message}</p>}
          </fieldset>
        </div>
      </Card>

      <Card title="Text" description="Plain text. Leave a blank line between paragraphs; start lines with “- ” for a bulleted list. Keep supportive home care clearly separate from treatment.">
        <div className="space-y-5">
          {sections.fields.map((f, i) => (
            <div key={f.id} className="space-y-2 rounded-md border border-slate-200 p-3">
              <div className="flex items-end gap-2">
                <TextField label={`Section ${i + 1} heading`} className="flex-1" error={errorAt(errors, `sections.${i}.heading`)} {...register(`sections.${i}.heading`)} />
                {sections.fields.length > 1 && <Button variant="secondary" size="sm" icon={Trash2} aria-label={`Remove section ${i + 1}`} onClick={() => sections.remove(i)} />}
              </div>
              <TextAreaField label={`Section ${i + 1} text`} rows={6} required error={errorAt(errors, `sections.${i}.body`)} {...register(`sections.${i}.body`)} />
            </div>
          ))}
          {errorAt(errors, 'sections') && <p className="text-xs font-medium text-red-700" role="alert">{errorAt(errors, 'sections')}</p>}
          <Button variant="secondary" size="sm" icon={Plus} onClick={() => sections.append({ heading: '', body: '' })}>Add a section</Button>
        </div>
      </Card>

      <Card title="Safety">
        <div className="space-y-5">
          <LineList name="warnings" label="Warnings" hint="Shown under “Important”. At least one is needed to publish." addLabel="Add a warning" control={control} register={register} errors={errors} />
          <LineList name="seekCare" label="Get medical help if" hint="Signs that need a health worker or emergency care. Needed for home care, first aid, hydration and warning-sign articles." addLabel="Add a sign" control={control} register={register} errors={errors} />
        </div>
      </Card>

      <Card title="Sources" description="Evidence-based, identifiable sources only (e.g. WHO, Nepal Ministry of Health and Population guidance). Give the address or a full reference, and its date where available.">
        <div className="space-y-4">
          {sources.fields.map((f, i) => (
            <div key={f.id} className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-2">
              <TextField label={`Source ${i + 1} name`} error={errorAt(errors, `sources.${i}.name`)} {...register(`sources.${i}.name`)} />
              <TextField label="Web address" type="url" placeholder="https://" error={errorAt(errors, `sources.${i}.url`)} {...register(`sources.${i}.url`)} />
              <TextField label="Reference" hint="Title, section or document number" className="sm:col-span-2" error={errorAt(errors, `sources.${i}.reference`)} {...register(`sources.${i}.reference`)} />
              <TextField label="Source date" type="date" error={errorAt(errors, `sources.${i}.date`)} {...register(`sources.${i}.date`)} />
              <div className="flex items-end gap-2">
                <SelectField label="That date is when it was" className="flex-1" options={[{ value: 'published', label: 'Published' }, { value: 'reviewed', label: 'Reviewed' }, { value: 'updated', label: 'Updated' }]} {...register(`sources.${i}.dateType`)} />
                <Button variant="secondary" size="sm" icon={Trash2} aria-label={`Remove source ${i + 1}`} onClick={() => sources.remove(i)} />
              </div>
            </div>
          ))}
          {sources.fields.length < 10 && <Button variant="secondary" size="sm" icon={Plus} onClick={() => sources.append({ ...EMPTY.sources[0] })}>Add a source</Button>}
          <TextField
            type="date"
            label="Last checked against the sources"
            hint="The day someone compared this text with the sources above."
            max={toDateInputValue()}
            className="max-w-xs"
            error={errors.lastVerifiedOn?.message}
            {...register('lastVerifiedOn')}
          />
        </div>
      </Card>

      {save.isError && !(save.error?.response?.data?.error?.details?.length) && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
      {save.isError && save.error?.response?.data?.error?.details?.length > 0 && <Alert tone="error">Some fields need attention. {apiErrorMessage(save.error)}</Alert>}
      {save.isSuccess && !formState.isDirty && <Alert tone="success">Draft saved.</Alert>}
      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending}>{article ? 'Save draft' : 'Create draft'}</Button>
      </div>
    </form>
  );
}

function ReadinessCard({ article }) {
  return (
    <Card title="Ready to publish?">
      {article.readiness.length ? (
        <ul className="space-y-2 text-sm">
          {article.readiness.map((r) => (
            <li key={r.path + r.message} className="flex gap-2 text-amber-900"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{r.message}</li>
          ))}
        </ul>
      ) : (
        <p className="flex gap-2 text-sm text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />Everything needed is in place.</p>
      )}
    </Card>
  );
}

function ReviewCard({ article }) {
  const queryClient = useQueryClient();
  const { register, handleSubmit, setError, formState, reset } = useServerForm({
    defaultValues: { outcome: 'approved', reviewerName: '', reviewerQualification: '', reviewerRegistration: '', reviewedOn: toDateInputValue(), notes: '' },
  });
  const record = useMutation({
    mutationFn: (body) => contentAdminApi.review(article.id, body),
    onSuccess: (saved) => {
      queryClient.setQueryData(['admin-content', saved.id], saved);
      queryClient.invalidateQueries({ queryKey: ['admin-content', 'list'] });
      reset();
    },
    onError: (err) => {
      for (const d of err?.response?.data?.error?.details ?? []) setError(d.path, { type: 'server', message: d.message });
    },
  });
  const r = article.review;
  return (
    <Card title="Clinical review">
      {r && (
        <div className="mb-4 space-y-1 text-sm">
          <ReviewState review={r} />
          <p className="text-slate-700">{r.reviewerName}, {r.reviewerQualification} (reg. {r.reviewerRegistration}) on {day(r.reviewedOn)}</p>
          {r.notes && <p className="text-slate-600">“{r.notes}”</p>}
          {!r.current && <p className="text-amber-800">The text was changed after this review, so it no longer counts.</p>}
        </div>
      )}
      <form onSubmit={handleSubmit((v) => record.mutate({ ...v, notes: v.notes || undefined }))} className="space-y-3" noValidate>
        <p className="text-xs text-slate-600">Record a review by a licensed clinician of the text as it is saved now. Saving changes to the text later cancels the approval.</p>
        <SelectField label="Outcome" options={[{ value: 'approved', label: 'Approved' }, { value: 'changes_requested', label: 'Changes requested' }]} {...register('outcome')} />
        <TextField label="Reviewer’s name" required error={formState.errors.reviewerName?.message} {...register('reviewerName')} />
        <TextField label="Qualification" required placeholder="e.g. MBBS, MD (Paediatrics)" error={formState.errors.reviewerQualification?.message} {...register('reviewerQualification')} />
        <TextField label="Registration number" required hint="Professional council registration" error={formState.errors.reviewerRegistration?.message} {...register('reviewerRegistration')} />
        <TextField label="Reviewed on" type="date" required max={toDateInputValue()} error={formState.errors.reviewedOn?.message} {...register('reviewedOn')} />
        <TextAreaField label="Notes" rows={2} {...register('notes')} />
        {record.isError && !record.error?.response?.data?.error?.details && <Alert tone="error">{apiErrorMessage(record.error)}</Alert>}
        <Button type="submit" variant="secondary" loading={record.isPending}>Record review</Button>
      </form>
    </Card>
  );
}

function PublishCard({ article }) {
  const queryClient = useQueryClient();
  const [checks, setChecks] = useState({ confirmSupportedBySources: false, confirmNoUnsupportedTreatments: false, confirmHomeCareDistinguished: false });
  const publish = useMutation({
    mutationFn: () => contentAdminApi.publish(article.id, checks),
    onSuccess: (saved) => {
      queryClient.setQueryData(['admin-content', saved.id], saved);
      queryClient.invalidateQueries({ queryKey: ['admin-content', 'list'] });
    },
  });
  const all = Object.values(checks).every(Boolean);
  const toggle = (key) => (e) => setChecks((c) => ({ ...c, [key]: e.target.checked }));
  return (
    <Card title="Publish">
      <div className="space-y-3">
        <CheckboxField label="The text is supported by the cited sources." checked={checks.confirmSupportedBySources} onChange={toggle('confirmSupportedBySources')} />
        <CheckboxField label="It promotes no unverified traditional remedies, dangerous practices or unsupported treatments." checked={checks.confirmNoUnsupportedTreatments} onChange={toggle('confirmNoUnsupportedTreatments')} />
        <CheckboxField label="Home care is presented as support, not treatment, and it says when to get medical help." checked={checks.confirmHomeCareDistinguished} onChange={toggle('confirmHomeCareDistinguished')} />
        {publish.isError && <Alert tone="error">{apiErrorMessage(publish.error)}</Alert>}
        <Button disabled={!all || article.readiness.length > 0} loading={publish.isPending} onClick={() => publish.mutate()}>
          Publish version {article.version}
        </Button>
        {article.readiness.length > 0 && <p className="text-xs text-slate-600">Publishing becomes possible when everything above is in place.</p>}
      </div>
    </Card>
  );
}

function PublishedActions({ article }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [verifiedOn, setVerifiedOn] = useState(toDateInputValue());
  const [withdraw, setWithdraw] = useState(false);
  const [reason, setReason] = useState('');
  const refresh = (saved) => {
    queryClient.setQueryData(['admin-content', saved.id], saved);
    queryClient.invalidateQueries({ queryKey: ['admin-content', 'list'] });
  };
  const revise = useMutation({ mutationFn: () => contentAdminApi.revise(article.id), onSuccess: (draft) => navigate(`/admin/content/${draft.id}`) });
  const verify = useMutation({ mutationFn: () => contentAdminApi.markVerified(article.id, { verifiedOn }), onSuccess: refresh });
  const archive = useMutation({ mutationFn: () => contentAdminApi.archive(article.id, { reason }), onSuccess: (saved) => { setWithdraw(false); refresh(saved); } });
  const error = revise.error ?? verify.error ?? archive.error;

  return (
    <Card title="Actions">
      <div className="space-y-4">
        {error && <Alert tone="error">{apiErrorMessage(error)}</Alert>}
        <div>
          <Button icon={Pencil} loading={revise.isPending} onClick={() => revise.mutate()}>Start a new version</Button>
          <p className="mt-1 text-xs text-slate-600">The published version stays online until the new one is reviewed and published.</p>
        </div>
        {article.status === 'published' && (
          <>
            <div className="flex items-end gap-2">
              <TextField type="date" label="Checked against sources on" value={verifiedOn} max={toDateInputValue()} onChange={(e) => setVerifiedOn(e.target.value)} />
              <Button variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}>Save</Button>
            </div>
            <Button variant="danger" onClick={() => setWithdraw(true)}>Withdraw from the site</Button>
          </>
        )}
      </div>
      <ConfirmDialog open={withdraw} onClose={() => setWithdraw(false)} onConfirm={() => archive.mutate()} loading={archive.isPending} title="Withdraw this article?" confirmLabel="Withdraw">
        <TextAreaField label="Reason" required rows={2} value={reason} onChange={(e) => setReason(e.target.value)} error={archive.error?.response?.data?.error?.details?.[0]?.message} />
      </ConfirmDialog>
    </Card>
  );
}

function VersionsCard({ article }) {
  return (
    <Card title="Versions" bodyClassName="p-0">
      <ul className="divide-y divide-slate-100 text-sm">
        {article.versions.map((v) => (
          <li key={v.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
            {v.id === article.id ? <span className="font-medium">Version {v.version} (this one)</span> : <Link to={`/admin/content/${v.id}`} className="text-brand-700 hover:underline">Version {v.version}</Link>}
            <StatusBadge status={v.status} label={ARTICLE_STATUS[v.status]} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function AdminContentEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isNew = id === 'new';
  const [view, setView] = useState('edit');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const query = useQuery({ queryKey: ['admin-content', id], queryFn: () => contentAdminApi.get(id), enabled: !isNew });
  const remove = useMutation({
    mutationFn: () => contentAdminApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-content', 'list'] });
      navigate('/admin/content');
    },
  });
  useDocumentTitle(isNew ? 'New article' : query.data?.title ?? 'Article');

  if (isNew) {
    return (
      <div className="mx-auto max-w-4xl">
        <PageHeader title="New health information article" description="It is saved as a draft. Nothing is public until a clinician has reviewed it and you publish it." />
        <ArticleForm onSaved={(a) => navigate(`/admin/content/${a.id}`, { replace: true })} />
      </div>
    );
  }
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const a = query.data;
  const latest = a.versions[0];

  return (
    <div>
      <PageHeader
        title={a.title}
        description={<>Version {a.version} · <StatusBadge status={a.status} label={ARTICLE_STATUS[a.status]} />{a.status === 'published' && <> · <Link to={`/health/${a.slug}`} className="text-brand-700 underline">View on the site</Link></>}</>}
        actions={a.status === 'draft' && <Button variant="secondary" icon={Trash2} onClick={() => setConfirmDelete(true)}>Delete draft</Button>}
      />
      {a.status === 'superseded' && latest && (
        <Alert tone="info" className="mb-4">This version was replaced. <Link to={`/admin/content/${latest.id}`} className="underline">Open version {latest.version}</Link>.</Alert>
      )}
      {a.status === 'archived' && <Alert tone="warning" className="mb-4">Withdrawn from the site{a.archiveReason ? `: ${a.archiveReason}` : ''}.</Alert>}

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div>
          {a.status === 'draft' && (
            <Tabs tabs={[{ key: 'edit', label: 'Edit' }, { key: 'preview', label: 'Preview' }]} value={view} onChange={setView} label="Draft view" />
          )}
          {a.status === 'draft' && view === 'edit' ? (
            <ArticleForm key={a.id} article={a} />
          ) : (
            <Card title={a.status === 'draft' ? 'Preview of the saved draft' : 'As shown on the site'} actions={<Eye className="h-4 w-4 text-slate-400" aria-hidden="true" />}>
              <ArticleView article={a} />
            </Card>
          )}
        </div>
        <aside className="space-y-6">
          {a.status === 'draft' ? (
            <>
              <ReadinessCard article={a} />
              <ReviewCard article={a} />
              <PublishCard article={a} />
            </>
          ) : (
            (a.status === 'published' || (a.status === 'archived' && latest?.id === a.id)) && <PublishedActions article={a} />
          )}
          <VersionsCard article={a} />
        </aside>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
        loading={remove.isPending}
        title="Delete this draft?"
        message={a.version > 1 ? 'The published version is not affected.' : 'The draft and its review record will be deleted.'}
        confirmLabel="Delete draft"
      />
    </div>
  );
}
