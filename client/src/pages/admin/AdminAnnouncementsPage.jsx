/**
 * Announcements: short notices for an audience (for example planned maintenance). A published
 * announcement shows in a banner at the top of the site from its start until its end, or until
 * it is archived. Publishing can also send it as a notification; that respects each person's
 * "announcements" notification setting and goes out when the announcement starts.
 */
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Clock, Eye, EyeOff, Megaphone, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, CheckboxField, ConfirmDialog, DataTable, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, Pagination, SelectField, StatusBadge, Tabs, TextAreaField, TextField } from '../../components/ui/index.js';
import { SEVERITY_STYLE } from '../../components/common/AnnouncementBanner.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { useServerForm } from '../../hooks/useServerForm.js';
import { apiErrorMessage, apiFieldErrors } from '../../services/api.js';
import { announcementsAdminApi } from '../../services/announcements.js';
import { formatDateTime, fromDateTimeInputValue, getDisplayTimeZone, toDateTimeInputValue } from '../../utils/format.js';
import { applyServerErrors } from '../../utils/validation.js';

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'published', label: 'Published' },
  { key: 'archived', label: 'Archived' },
];
const SEVERITY_TONE = { info: 'blue', maintenance: 'amber', important: 'red' };

/** Whether a published announcement is showing now, waiting for its start, or over. */
function showingState(a, now = Date.now()) {
  if (a.status !== 'published') return null;
  if (a.startsAt && new Date(a.startsAt).getTime() > now) return { label: 'Scheduled', tone: 'blue', icon: Clock };
  if (a.endsAt && new Date(a.endsAt).getTime() <= now) return { label: 'Ended', tone: 'slate', icon: EyeOff };
  return { label: 'Showing now', tone: 'green', icon: Eye };
}

function notificationText(a) {
  switch (a.fanout.status) {
    case 'queued':
      return 'Notification queued: it goes out when the announcement starts.';
    case 'done':
      return `Sent as a notification to ${a.fanout.recipients} ${a.fanout.recipients === 1 ? 'person' : 'people'}.`;
    case 'cancelled':
      return 'Notification cancelled: archived before it was sent.';
    default:
      return a.status === 'draft' ? null : 'Banner only, no notification.';
  }
}

function invalidate(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['admin-announcements'] });
  queryClient.invalidateQueries({ queryKey: ['announcements'] });
}

export default function AdminAnnouncementsPage() {
  useDocumentTitle('Announcements');
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // announcement | 'new' | null
  const [publishing, setPublishing] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const params = { page, limit: 20, ...(status !== 'all' ? { status } : {}) };
  const query = useQuery({ queryKey: ['admin-announcements', params], queryFn: () => announcementsAdminApi.list(params), placeholderData: keepPreviousData });

  const archive = useMutation({
    mutationFn: (id) => announcementsAdminApi.archive(id),
    onSuccess: () => {
      invalidate(queryClient);
      setArchiving(null);
    },
  });
  const remove = useMutation({
    mutationFn: (id) => announcementsAdminApi.remove(id),
    onSuccess: () => {
      invalidate(queryClient);
      setDeleting(null);
    },
  });

  const columns = [
    {
      key: 'title',
      header: 'Announcement',
      render: (a) => {
        const Icon = SEVERITY_STYLE[a.severity]?.icon;
        return (
          <div className="max-w-md space-y-1">
            <p className="font-medium text-slate-900">{a.title}</p>
            <p className="line-clamp-2 text-xs text-slate-600">{a.body}</p>
            <Badge tone={SEVERITY_TONE[a.severity]} icon={Icon}>{a.severityLabel}</Badge>
          </div>
        );
      },
    },
    { key: 'audience', header: 'Audience', render: (a) => <span className="text-sm">{a.audienceLabel}</span> },
    {
      key: 'window',
      header: 'Shown',
      render: (a) => (
        <div className="space-y-0.5 text-xs text-slate-700">
          <p>From: {a.startsAt ? formatDateTime(a.startsAt) : 'when published'}</p>
          <p>Until: {a.endsAt ? formatDateTime(a.endsAt) : 'archived'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => {
        const showing = showingState(a);
        const note = notificationText(a);
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-1">
              <StatusBadge status={a.status} />
              {showing && <Badge tone={showing.tone} icon={showing.icon}>{showing.label}</Badge>}
            </div>
            {note && <p className="max-w-[14rem] text-xs text-slate-600">{note}</p>}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (a) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          {a.status !== 'archived' && (
            <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(a)} aria-label={`Edit ${a.title}`}>
              Edit
            </Button>
          )}
          {a.status === 'draft' && (
            <>
              <Button size="sm" icon={Send} onClick={() => setPublishing(a)} aria-label={`Publish ${a.title}`}>
                Publish
              </Button>
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setDeleting(a)} aria-label={`Delete ${a.title}`}>
                Delete
              </Button>
            </>
          )}
          {a.status === 'published' && (
            <Button size="sm" variant="ghost" icon={Archive} onClick={() => setArchiving(a)} aria-label={`Archive ${a.title}`}>
              Archive
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Announcements"
        description="Short notices shown in a banner at the top of the site, for example planned maintenance. Publishing can also send one as a notification to its audience."
        actions={<Button icon={Plus} onClick={() => setEditing('new')}>New announcement</Button>}
      />
      <Alert tone="info">
        Announcements are for service notices. Do not use them for health advice or personal information: anything written here is shown to everyone in the audience.
      </Alert>
      <Tabs
        tabs={STATUS_TABS}
        value={status}
        onChange={(s) => {
          setStatus(s);
          setPage(1);
        }}
        label="Announcement status"
      />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <>
          <DataTable
            caption="Announcements"
            columns={columns}
            rows={query.data.items}
            empty={
              <EmptyState
                icon={Megaphone}
                title={status === 'all' ? 'No announcements yet' : `No ${STATUS_TABS.find((t) => t.key === status).label.toLowerCase()}`}
                description="Create one to tell people about planned maintenance or other service news."
              />
            }
          />
          <Pagination meta={query.data.meta} onPageChange={setPage} />
        </>
      )}

      {editing && <AnnouncementDialog announcement={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {publishing && <PublishDialog announcement={publishing} onClose={() => setPublishing(null)} />}
      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => {
          setArchiving(null);
          archive.reset();
        }}
        onConfirm={() => archive.mutate(archiving.id)}
        loading={archive.isPending}
        title="Archive this announcement?"
        message="It stops showing straight away and cannot be published again. A notification that has not gone out yet is cancelled; one already sent stays in people's notifications."
        confirmLabel="Archive"
      >
        {archive.isError && <Alert tone="error">{apiErrorMessage(archive.error)}</Alert>}
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() => remove.mutate(deleting.id)}
        loading={remove.isPending}
        title="Delete this draft?"
        message={deleting ? `“${deleting.title}” will be deleted. It was never shown to anyone.` : ''}
        confirmLabel="Delete draft"
      >
        {remove.isError && <Alert tone="error">{apiErrorMessage(remove.error)}</Alert>}
      </ConfirmDialog>
    </div>
  );
}

function AnnouncementDialog({ announcement, onClose }) {
  const queryClient = useQueryClient();
  const { data: meta } = useMeta();
  const published = announcement?.status === 'published';
  const audienceLocked = published && announcement.fanout.status !== 'not_requested';
  const { register, handleSubmit, setError, formState } = useServerForm({
    defaultValues: {
      title: announcement?.title ?? '',
      body: announcement?.body ?? '',
      audience: announcement?.audience ?? 'everyone',
      severity: announcement?.severity ?? 'info',
      startsAt: toDateTimeInputValue(announcement?.startsAt),
      endsAt: toDateTimeInputValue(announcement?.endsAt),
    },
  });
  const save = useMutation({
    mutationFn: (body) => (announcement ? announcementsAdminApi.update(announcement.id, body) : announcementsAdminApi.create(body)),
    onSuccess: () => {
      invalidate(queryClient);
      onClose();
    },
  });
  const e = formState.errors;
  const submit = (v) =>
    save.mutate(
      {
        title: v.title,
        body: v.body,
        audience: v.audience,
        severity: v.severity,
        startsAt: fromDateTimeInputValue(v.startsAt) || null,
        endsAt: fromDateTimeInputValue(v.endsAt) || null,
      },
      { onError: (err) => applyServerErrors(err, setError) },
    );
  const audiences = (meta?.announcementAudiences ?? []).map((a) => ({ value: a.key, label: a.label }));
  const severities = (meta?.announcementSeverities ?? []).map((s) => ({ value: s.key, label: s.label }));

  return (
    <Modal
      open
      onClose={onClose}
      title={announcement ? 'Edit announcement' : 'New announcement'}
      description={published ? 'This announcement is published: changes show straight away.' : 'Saved as a draft. Nobody sees it until you publish it.'}
      size="lg"
    >
      <form onSubmit={handleSubmit(submit)} className="space-y-3" noValidate>
        <TextField label="Title" required maxLength={120} {...register('title', { required: 'Enter a title', validate: (t) => t.trim().length > 0 || 'Enter a title' })} error={e.title?.message} />
        <TextAreaField
          label="Message"
          required
          rows={4}
          maxLength={2000}
          hint="Plain text. Keep it short: it is shown at the top of every page for this audience."
          {...register('body', { required: 'Enter the message', validate: (t) => t.trim().length > 0 || 'Enter the message' })}
          error={e.body?.message}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Audience"
            options={audiences}
            disabled={audienceLocked}
            hint={audienceLocked ? 'It was sent as a notification to this audience, so the audience cannot change.' : undefined}
            {...register('audience')}
            error={e.audience?.message}
          />
          <SelectField label="Type" options={severities} {...register('severity')} error={e.severity?.message} />
          <TextField
            label="Show from"
            type="datetime-local"
            hint={published ? 'Leave empty to keep the current start.' : 'Leave empty to start when it is published.'}
            {...register('startsAt')}
            error={e.startsAt?.message}
          />
          <TextField
            label="Show until"
            type="datetime-local"
            hint="Leave empty to show it until it is archived."
            {...register('endsAt', { validate: (end, values) => !end || !values.startsAt || end > values.startsAt || 'The end must be after the start.' })}
            error={e.endsAt?.message}
          />
        </div>
        <p className="text-xs text-slate-500">Times are in {getDisplayTimeZone()}, your account time zone.</p>
        {save.isError && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{announcement ? 'Save changes' : 'Save draft'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function PublishDialog({ announcement: a, onClose }) {
  const queryClient = useQueryClient();
  const [notifyUsers, setNotifyUsers] = useState(false);
  const publish = useMutation({
    mutationFn: () => announcementsAdminApi.publish(a.id, { notifyUsers }),
    onSuccess: () => {
      invalidate(queryClient);
      onClose();
    },
  });
  const fieldErrors = Object.values(apiFieldErrors(publish.error));
  const style = SEVERITY_STYLE[a.severity] ?? SEVERITY_STYLE.info;

  return (
    <Modal
      open
      onClose={onClose}
      title="Publish announcement"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button icon={Send} loading={publish.isPending} onClick={() => publish.mutate()}>
            Publish
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</p>
          <div className={`flex gap-3 rounded-md border p-3 ${style.box}`}>
            <style.icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`} aria-hidden="true" />
            <div>
              <p className="font-semibold">{a.title}</p>
              <p className="whitespace-pre-line">{a.body}</p>
              <p className="mt-1 text-xs opacity-80">{a.severityLabel}</p>
            </div>
          </div>
        </div>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
          <dt className="font-medium text-slate-600">Audience</dt>
          <dd>{a.audienceLabel}</dd>
          <dt className="font-medium text-slate-600">Shown from</dt>
          <dd>{a.startsAt ? formatDateTime(a.startsAt) : 'Now, when you publish'}</dd>
          <dt className="font-medium text-slate-600">Shown until</dt>
          <dd>{a.endsAt ? formatDateTime(a.endsAt) : 'You archive it'}</dd>
        </dl>
        <CheckboxField
          label="Also send it as a notification"
          hint={`Each signed-in person in the audience gets it in their notifications, and by email or push if they allow those. People who turned off announcement notifications are skipped${a.audience === 'everyone' ? ', and visitors who are not signed in only see the banner' : ''}. It goes out when the announcement starts and cannot be recalled after that.`}
          checked={notifyUsers}
          onChange={(e) => setNotifyUsers(e.target.checked)}
        />
        {publish.isError && (
          <Alert tone="error">
            {apiErrorMessage(publish.error)}
            {fieldErrors.length > 0 && <span className="mt-1 block">{fieldErrors.join(' ')}</span>}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
