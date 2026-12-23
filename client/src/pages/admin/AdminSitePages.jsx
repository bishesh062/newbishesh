/**
 * Site pages and contact settings (stored in MongoDB).
 *
 * Editing saves a draft that visitors do not see; "Publish" replaces the public page with a new
 * version and keeps the old ones. Privacy and Terms show a "not reviewed by a lawyer" notice
 * until a legal review of the published version is recorded here.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, Eye, Pencil } from 'lucide-react';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, ErrorState, LoadingBlock, Modal, PageHeader, TextAreaField, TextField } from '../../components/ui/index.js';
import { PageBlocks } from '../../components/content/PageBlocks.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useServerForm } from '../../hooks/useServerForm.js';
import { apiErrorMessage } from '../../services/api.js';
import { siteAdminApi, SITE_PAGE_LABELS, SITE_PAGE_PATHS } from '../../services/site.js';
import { formatDate, formatDateTime, toDateInputValue } from '../../utils/format.js';
import { toBlocks } from '../../utils/pageBlocks.js';
import { applyServerErrors } from '../../utils/validation.js';

function LegalState({ legal }) {
  if (!legal.required) return <span className="text-slate-500">Not needed</span>;
  return legal.reviewed ? <Badge tone="green" icon={CheckCircle2}>Reviewed</Badge> : <Badge tone="amber" icon={CircleAlert}>Not reviewed</Badge>;
}

// ----- List and settings -----

export function AdminSitePagesPage() {
  useDocumentTitle('Site pages');
  const pages = useQuery({ queryKey: ['admin-site', 'pages'], queryFn: siteAdminApi.pages });
  return (
    <div className="space-y-6">
      <PageHeader title="Site pages" description="The information pages and contact details visitors see. Changes are saved as a draft and go live only when you publish them." />
      {pages.isPending && <LoadingBlock />}
      {pages.isError && <ErrorState error={pages.error} onRetry={() => pages.refetch()} />}
      {pages.data && (
        <DataTable
          caption="Site pages"
          rows={pages.data}
          rowKey={(p) => p.slug}
          columns={[
            { key: 'page', header: 'Page', render: (p) => <span className="font-medium">{SITE_PAGE_LABELS[p.slug]}</span> },
            { key: 'version', header: 'Published', render: (p) => `Version ${p.published.version}, ${formatDate(p.published.publishedAt)}` },
            { key: 'draft', header: 'Draft', render: (p) => (p.draft ? <Badge tone="blue">Unpublished changes</Badge> : <span className="text-slate-500">None</span>) },
            { key: 'legal', header: 'Legal review', render: (p) => <LegalState legal={p.legalReview} /> },
            { key: 'actions', header: <span className="sr-only">Actions</span>, render: (p) => <Button size="sm" variant="secondary" icon={Pencil} to={`/admin/site/${p.slug}`} aria-label={`Edit ${SITE_PAGE_LABELS[p.slug]}`}>Edit</Button> },
          ]}
        />
      )}
      <ContactSettingsCard />
    </div>
  );
}

function ContactSettingsCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ['admin-site', 'settings'], queryFn: siteAdminApi.settings });
  if (settings.isPending) return <LoadingBlock />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => settings.refetch()} />;
  return <ContactSettingsForm initial={settings.data} onSaved={(s) => { queryClient.setQueryData(['admin-site', 'settings'], s); queryClient.invalidateQueries({ queryKey: ['site-settings'] }); }} />;
}

function ContactSettingsForm({ initial, onSaved }) {
  const { register, handleSubmit, setError, formState } = useServerForm({ defaultValues: { contactEmail: initial.contactEmail ?? '', contactNote: initial.contactNote ?? '' } });
  const save = useMutation({
    mutationFn: siteAdminApi.saveSettings,
    onSuccess: onSaved,
    onError: (err) => applyServerErrors(err, setError),
  });
  return (
    <Card title="Contact details" description="Shown on the Contact page. Leave the address empty until there is a mailbox someone reads.">
      <form onSubmit={handleSubmit((values) => save.mutate(values))} className="space-y-4" noValidate>
        <TextField label="Contact email (optional)" type="email" {...register('contactEmail')} error={formState.errors.contactEmail?.message} />
        <TextAreaField label="Note under the address (optional)" rows={2} maxLength={500} {...register('contactNote')} error={formState.errors.contactNote?.message} />
        {save.isError && !Object.keys(formState.errors).length && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="flex items-center gap-3">
          <Button type="submit" loading={save.isPending}>Save contact details</Button>
          <span role="status" className="text-sm text-slate-600">{save.isSuccess && !save.isPending ? 'Saved.' : ''}</span>
        </div>
      </form>
    </Card>
  );
}

// ----- Editor -----

export function AdminSitePageEditor() {
  const { slug } = useParams();
  const label = SITE_PAGE_LABELS[slug] ?? 'Page';
  useDocumentTitle(`Edit ${label}`);
  const page = useQuery({ queryKey: ['admin-site', 'page', slug], queryFn: () => siteAdminApi.page(slug) });
  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit: ${label}`}
        description={<Link className="text-brand-700 underline" to="/admin/site">Back to site pages</Link>}
        actions={SITE_PAGE_PATHS[slug] ? <Button variant="secondary" icon={Eye} to={SITE_PAGE_PATHS[slug]}>View public page</Button> : null}
      />
      {page.isPending && <LoadingBlock />}
      {page.isError && <ErrorState error={page.error} onRetry={() => page.refetch()} />}
      {page.data && (
        <>
          <DraftEditor key={`${page.data.published.version}-${page.data.draft ? 'draft' : 'pub'}`} page={page.data} />
          {page.data.legalReview.required && <LegalReviewCard page={page.data} />}
          <VersionsCard page={page.data} />
        </>
      )}
    </div>
  );
}

function DraftEditor({ page }) {
  const queryClient = useQueryClient();
  const start = page.draft ?? page.published;
  const { register, handleSubmit, setError, formState, watch } = useServerForm({ defaultValues: { title: start.title, intro: start.intro ?? '', body: start.body } });
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const store = (saved) => {
    queryClient.setQueryData(['admin-site', 'page', page.slug], saved);
    queryClient.invalidateQueries({ queryKey: ['admin-site', 'pages'] });
  };
  const save = useMutation({ mutationFn: (values) => siteAdminApi.saveDraft(page.slug, values), onSuccess: store, onError: (err) => applyServerErrors(err, setError) });
  const publish = useMutation({
    mutationFn: () => siteAdminApi.publish(page.slug, { expectedVersion: page.published.version }),
    onSuccess: (saved) => {
      store(saved);
      queryClient.invalidateQueries({ queryKey: ['site-page', page.slug] });
      setConfirmPublish(false);
    },
  });
  const discard = useMutation({ mutationFn: () => siteAdminApi.discardDraft(page.slug), onSuccess: (saved) => { store(saved); setConfirmDiscard(false); } });

  const values = watch();
  const unsaved = page.draft
    ? values.title !== page.draft.title || values.intro !== (page.draft.intro ?? '') || values.body !== page.draft.body
    : values.title !== page.published.title || values.intro !== (page.published.intro ?? '') || values.body !== page.published.body;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card
        title={page.draft ? 'Draft (not public)' : 'Text'}
        description={page.draft ? `Saved ${formatDateTime(page.draft.updatedAt)}${page.draft.updatedBy ? ` by ${page.draft.updatedBy}` : ''}. Visitors still see version ${page.published.version}.` : `Visitors see version ${page.published.version}. Saving creates a draft.`}
      >
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
          <TextField label="Title" required maxLength={120} {...register('title', { required: 'Title is required' })} error={formState.errors.title?.message} />
          <TextAreaField label="Introduction (optional)" rows={2} maxLength={400} {...register('intro')} error={formState.errors.intro?.message} />
          <TextAreaField
            label="Page text"
            required
            rows={16}
            maxLength={20000}
            hint='Start a line with "## " for a heading or "- " for a bullet point. Leave a blank line between paragraphs. {appName} shows the product name.'
            {...register('body', { required: 'Page text is required' })}
            error={formState.errors.body?.message}
          />
          {save.isError && !Object.keys(formState.errors).length && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
          {publish.isError && <Alert tone="error">{apiErrorMessage(publish.error)}</Alert>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="secondary" loading={save.isPending} disabled={!unsaved}>Save draft</Button>
            <Button onClick={() => setConfirmPublish(true)} disabled={!page.draft || unsaved}>Publish</Button>
            {page.draft && <Button variant="ghost" onClick={() => setConfirmDiscard(true)}>Discard draft</Button>}
            <span role="status" className="text-sm text-slate-600">{unsaved ? 'Unsaved changes. Save the draft before publishing.' : ''}</span>
          </div>
        </form>
      </Card>
      <Card title="Preview" description="How the page will look once published.">
        <h2 className="text-2xl font-semibold tracking-tight">{values.title || 'Untitled'}</h2>
        {values.intro && <p className="mt-2 text-slate-600">{values.intro}</p>}
        <div className="prose-simple mt-4">
          <PageBlocks blocks={toBlocks(values.body)} />
        </div>
      </Card>
      <ConfirmDialog
        open={confirmPublish}
        onClose={() => setConfirmPublish(false)}
        onConfirm={() => publish.mutate()}
        loading={publish.isPending}
        tone="primary"
        title="Publish this page?"
        confirmLabel={`Publish version ${page.published.version + 1}`}
        message={page.legalReview.required ? 'Visitors will see the new text at once. The legal review applies to the current version only, so the page will show a "not reviewed" notice until a review of the new text is recorded.' : 'Visitors will see the new text at once. The current version stays in the history.'}
      />
      <ConfirmDialog open={confirmDiscard} onClose={() => setConfirmDiscard(false)} onConfirm={() => discard.mutate()} loading={discard.isPending} title="Discard the draft?" confirmLabel="Discard draft" message="The unpublished changes will be lost. The public page does not change." />
    </div>
  );
}

function LegalReviewCard({ page }) {
  const queryClient = useQueryClient();
  const { register, handleSubmit, setError, formState, reset } = useServerForm({ defaultValues: { reviewerName: '', reviewedOn: toDateInputValue(), notes: '' } });
  const record = useMutation({
    mutationFn: (values) => siteAdminApi.legalReview(page.slug, values),
    onSuccess: (saved) => {
      queryClient.setQueryData(['admin-site', 'page', page.slug], saved);
      queryClient.invalidateQueries({ queryKey: ['admin-site', 'pages'] });
      queryClient.invalidateQueries({ queryKey: ['site-page', page.slug] });
      reset();
    },
    onError: (err) => applyServerErrors(err, setError),
  });
  const { last, reviewed } = page.legalReview;
  return (
    <Card title="Legal review" description={`Record a review only after a lawyer has read version ${page.published.version} as published.`}>
      {reviewed ? (
        <Alert tone="success">Version {last.version} was reviewed by {last.reviewerName} on {formatDate(last.reviewedOn)}.</Alert>
      ) : (
        <Alert tone="warning">
          {last ? `The last review (by ${last.reviewerName}) was of version ${last.version}. The published text has changed since.` : 'No legal review has been recorded.'} The public page says the text has not been reviewed by a lawyer.
        </Alert>
      )}
      <form onSubmit={handleSubmit((v) => record.mutate(v))} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate>
        <TextField label="Reviewer (name and firm)" required {...register('reviewerName', { required: 'Enter who reviewed it' })} error={formState.errors.reviewerName?.message} />
        <TextField label="Reviewed on" type="date" required {...register('reviewedOn', { required: 'Enter the review date' })} error={formState.errors.reviewedOn?.message} />
        <div className="sm:col-span-2">
          <TextAreaField label="Notes (optional)" rows={2} maxLength={1000} {...register('notes')} error={formState.errors.notes?.message} />
        </div>
        {record.isError && !Object.keys(formState.errors).length && <Alert tone="error" className="sm:col-span-2">{apiErrorMessage(record.error)}</Alert>}
        <div className="sm:col-span-2">
          <Button type="submit" variant="secondary" loading={record.isPending}>Record legal review of version {page.published.version}</Button>
        </div>
      </form>
    </Card>
  );
}

function VersionsCard({ page }) {
  const [open, setOpen] = useState(null);
  const version = useQuery({ queryKey: ['admin-site', 'version', page.slug, open], queryFn: () => siteAdminApi.version(page.slug, open), enabled: open != null });
  return (
    <Card title="Published versions" description="Every version that has been public. Older versions are kept for reference.">
      <ul className="divide-y divide-slate-100">
        {(page.revisions ?? []).map((r) => (
          <li key={r.version} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <span>
              <span className="font-medium">Version {r.version}</span>
              {r.version === page.published.version && <Badge tone="green" className="ml-2">Public</Badge>}
              <span className="block text-slate-600">{formatDateTime(r.publishedAt)}{r.publishedBy ? ` by ${r.publishedBy}` : ''}</span>
            </span>
            <Button size="sm" variant="ghost" icon={Eye} onClick={() => setOpen(r.version)} aria-label={`View version ${r.version}`}>View</Button>
          </li>
        ))}
      </ul>
      <Modal open={open != null} onClose={() => setOpen(null)} title={`Version ${open ?? ''}`} size="lg">
        {version.isPending && <LoadingBlock />}
        {version.isError && <ErrorState error={version.error} />}
        {version.data && (
          <div>
            <h2 className="text-xl font-semibold">{version.data.title}</h2>
            {version.data.intro && <p className="mt-2 text-slate-600">{version.data.intro}</p>}
            <div className="prose-simple mt-4"><PageBlocks blocks={toBlocks(version.data.body)} /></div>
          </div>
        )}
      </Modal>
    </Card>
  );
}
