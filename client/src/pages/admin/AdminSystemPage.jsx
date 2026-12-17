/**
 * System status for Super Admins: what is running, what is configured and what needs attention.
 * The server reports counts and settings only; job contents are never shown and error text is
 * scrubbed of email addresses and tokens before it reaches this page.
 */
import { Fragment } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info, Mail, OctagonAlert, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { Alert, Button, Card, DataTable, ErrorState, LoadingBlock, PageHeader, Spinner } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { systemApi } from '../../services/announcements.js';
import { formatDateTime, formatRelative, formatTime } from '../../utils/format.js';

const OVERALL = {
  ok: { tone: 'success', title: 'Everything checked is working' },
  degraded: { tone: 'warning', title: 'Working, with problems to look at' },
  down: { tone: 'error', title: 'Something important is not working' },
};
const LEVEL = {
  critical: { icon: OctagonAlert, label: 'Critical', className: 'text-red-700' },
  warning: { icon: AlertTriangle, label: 'Warning', className: 'text-amber-700' },
  info: { icon: Info, label: 'Note', className: 'text-sky-700' },
};
const LEVEL_ORDER = { critical: 0, warning: 1, info: 2 };

function formatUptime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return `${days} d ${hours % 24} h`;
  if (hours) return `${hours} h ${minutes % 60} min`;
  return `${minutes} min`;
}

function formatWait(seconds) {
  if (!seconds) return 'None';
  if (seconds < 60) return `${seconds} s`;
  return `${Math.round(seconds / 60)} min`;
}

/** A yes/no state shown with an icon and a word, never colour alone. */
function Flag({ ok, yes = 'Yes', no = 'No', warn = true }) {
  const Icon = ok ? CheckCircle2 : warn ? XCircle : Info;
  return (
    <span className={clsx('inline-flex items-center gap-1', ok ? 'text-emerald-800' : warn ? 'text-red-800' : 'text-slate-700')}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {ok ? yes : no}
    </span>
  );
}

function Facts({ items }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {items.filter(Boolean).map(([term, value]) => (
        <Fragment key={term}>
          <dt className="text-slate-600">{term}</dt>
          <dd className="font-medium text-slate-900">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function Tally({ counts, labels }) {
  return (
    <p className="text-sm text-slate-700">
      {labels.map(([key, label], i) => (
        <span key={key}>
          {i > 0 && ' · '}
          <span className="font-semibold text-slate-900">{counts[key] ?? 0}</span> {label}
        </span>
      ))}
    </p>
  );
}

export default function AdminSystemPage() {
  useDocumentTitle('System status');
  const query = useQuery({ queryKey: ['admin-system'], queryFn: systemApi.status, refetchInterval: 30_000 });
  const s = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="System status"
        description="What is running, what is configured and what needs attention. This page shows counts and settings only, never personal data."
        actions={
          <Button variant="secondary" icon={RefreshCw} loading={query.isFetching} onClick={() => query.refetch()}>
            Check again
          </Button>
        }
      >
        {s && <p className="mt-1 text-xs text-slate-500">Checked at {formatTime(s.checkedAt)}. Updates every 30 seconds.</p>}
      </PageHeader>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {s && (
        <>
          <Overall status={s} />
          <div className="grid gap-6 xl:grid-cols-2">
            <JobsCard jobs={s.jobs} />
            <div className="space-y-6">
              <EmailCard email={s.notifications.email} />
              <PushCard push={s.notifications.push} />
            </div>
          </div>
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            <Card title="Database">
              <Facts items={[['Connection', <Flag key="db" ok={s.database.connected} yes="Connected" no="Not connected" />], s.database.connected && ['Response time', `${s.database.latencyMs} ms`]]} />
            </Card>
            <Card title="Maps">
              <Facts
                items={[
                  ['Provider', s.maps.enabled ? s.maps.label ?? s.maps.name : <Flag key="maps" ok={false} no="Not configured" />],
                  s.maps.enabled && ['Shown on map', s.maps.canPlotOnMap ? 'Yes' : 'No (list only, by its terms)'],
                  s.maps.attribution && ['Attribution', s.maps.attribution],
                ]}
              />
            </Card>
            <Card title="Security settings">
              <Facts
                items={[
                  ['Rate limiting', <Flag key="rl" ok={s.security.rateLimiting} yes="On" no="Off" />],
                  ['Secure cookies', <Flag key="sc" ok={s.security.secureCookies} yes="On" no="Off (needs HTTPS in production)" warn={s.app.environment === 'production'} />],
                  ['SameSite', s.security.sameSite],
                  ['Sign-in secret', <Flag key="jwt" ok={!s.security.ephemeralJwtSecret} yes="Set" no="Random at each start" />],
                ]}
              />
            </Card>
            <Card title="Content and safety">
              <Facts
                items={[
                  ['Verified emergency numbers', <Link key="ec" to="/admin/emergency-contacts" className="text-brand-700 underline">{s.content.verifiedEmergencyContacts}</Link>],
                  ['Symptom rules', <Link key="r" to="/admin/rules" className="underline"><Flag ok={s.content.symptomRulesReviewed} yes="Clinician approved" no="Not approved" /></Link>],
                  ['Published health articles', <Link key="hc" to="/admin/content" className="text-brand-700 underline">{s.content.publishedHealthArticles}</Link>],
                  ['Published medicines', <Link key="m" to="/admin/medicines" className="text-brand-700 underline">{s.content.publishedMedicines}</Link>],
                ]}
              />
            </Card>
            <Card title="Application">
              <Facts
                items={[
                  ['Name', s.app.name],
                  ['Version', s.app.version],
                  ['Environment', s.app.environment],
                  ['Node.js', s.app.node],
                  ['Running for', formatUptime(s.app.uptimeSeconds)],
                  ['Default time zone', s.app.timezone],
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Overall({ status }) {
  const o = OVERALL[status.overall] ?? OVERALL.degraded;
  const items = [...status.attention].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  return (
    <Alert tone={o.tone} title={o.title}>
      {items.length ? (
        <ul className="mt-1 space-y-1.5">
          {items.map((a) => {
            const level = LEVEL[a.level] ?? LEVEL.info;
            return (
              <li key={`${a.area}:${a.message}`} className="flex gap-2">
                <level.icon className={clsx('mt-0.5 h-4 w-4 shrink-0', level.className)} aria-hidden="true" />
                <span>
                  <span className="font-semibold">{level.label}, {a.area}:</span> {a.message}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        'No problems found.'
      )}
    </Alert>
  );
}

function JobsCard({ jobs }) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: (id) => systemApi.retryJob(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-system'] }),
  });
  return (
    <Card title="Background jobs" description="Emails, push notifications, reminders and announcements are sent by a background worker.">
      <div className="space-y-5">
        <div>
          <h3 className="mb-1.5 text-sm font-semibold text-slate-900">Workers</h3>
          {jobs.workers.length ? (
            <ul className="space-y-1 text-sm">
              {jobs.workers.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-x-2">
                  <Flag ok yes="Running" />
                  <span className="text-slate-700">
                    {w.hostname} (process {w.pid}), started {formatDateTime(w.startedAt)}, last seen {formatRelative(w.lastSeenAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">
              <Flag ok={false} no="No worker has reported in the last 2 minutes." />{' '}
              <span className="text-slate-600">
                {jobs.runsInApiProcess ? 'Jobs are set to run inside the API process; check the server log.' : 'Start one with npm run worker -w server.'}
              </span>
            </p>
          )}
        </div>
        <Facts
          items={[
            ['Waiting to run now', jobs.dueNow],
            ['Longest wait', formatWait(jobs.oldestDueSeconds)],
            ['Done in last 24 h', jobs.completedLast24h],
            ['Failed in last 24 h', jobs.failedLast24h ? <Flag key="f" ok={false} no={String(jobs.failedLast24h)} /> : 0],
            ['Scheduled for later', Math.max(0, jobs.counts.queued - jobs.dueNow)],
          ]}
        />
        {jobs.byType.length > 0 && (
          <DataTable
            caption="Unfinished and failed jobs by type"
            rowKey={(r) => r.type}
            columns={[
              { key: 'type', header: 'Job type', render: (r) => <code className="text-xs">{r.type}</code> },
              { key: 'queued', header: 'Waiting' },
              { key: 'running', header: 'Running' },
              { key: 'failed', header: 'Failed' },
            ]}
            rows={jobs.byType}
          />
        )}
        <div>
          <h3 className="mb-1.5 text-sm font-semibold text-slate-900">Recent failures</h3>
          {retry.isError && <Alert tone="error" className="mb-2">{apiErrorMessage(retry.error)}</Alert>}
          {jobs.recentFailures.length ? (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {jobs.recentFailures.map((j) => (
                <li key={j.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p>
                      <code className="text-xs">{j.type}</code>{' '}
                      <span className="text-slate-600">
                        failed {formatRelative(j.updatedAt)} after {j.attempts} of {j.maxAttempts} attempts
                      </span>
                    </p>
                    {j.error && <p className="mt-0.5 break-words font-mono text-xs text-red-800">{j.error}</p>}
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={RotateCcw}
                    loading={retry.isPending && retry.variables === j.id}
                    onClick={() => retry.mutate(j.id)}
                    aria-label={`Retry ${j.type} job`}
                  >
                    Retry
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">No failed jobs.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

const DELIVERY_LABELS = [
  ['sent', 'sent'],
  ['failed', 'failed'],
  ['queued', 'waiting'],
  ['skipped', 'skipped by preference'],
];

function EmailCard({ email }) {
  const send = useMutation({ mutationFn: systemApi.testEmail });
  const providerNote = email.live
    ? 'Email is handed to the configured SMTP server.'
    : email.provider === 'console'
      ? 'Email is not delivered: it is only printed to the server log.'
      : 'Email is not delivered: it is kept in memory (tests only).';
  return (
    <Card
      title="Email"
      actions={
        <Button size="sm" variant="secondary" icon={Mail} loading={send.isPending} onClick={() => send.mutate()}>
          Send test email
        </Button>
      }
    >
      <div className="space-y-3">
        <Facts items={[['Provider', email.provider], ['Delivery', <Flag key="e" ok={email.live} yes="Live" no="Not delivered" />]]} />
        <p className="text-sm text-slate-600">{providerNote}</p>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Notification emails, last 24 hours</p>
          <Tally counts={email} labels={DELIVERY_LABELS} />
        </div>
        {send.isError && <Alert tone="error">{apiErrorMessage(send.error)}</Alert>}
        {send.data && <TestEmailResult key={send.data.jobId} request={send.data} />}
      </div>
    </Card>
  );
}

function PushCard({ push }) {
  return (
    <Card title="Browser push">
      <div className="space-y-3">
        <Facts
          items={[
            ['Configured', <Flag key="p" ok={push.configured} yes="Yes" no="No (VAPID keys missing)" warn={false} />],
            ['Subscribed browsers', push.subscriptions],
          ]}
        />
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Push notifications, last 24 hours</p>
          <Tally counts={push} labels={DELIVERY_LABELS} />
          <p className="mt-1 text-xs text-slate-500">“Sent” means the browser's push service accepted it; it does not confirm the device showed it.</p>
        </div>
      </div>
    </Card>
  );
}

/** Follows the test email's job until it finishes, and says what that does and does not prove. */
function TestEmailResult({ request }) {
  const job = useQuery({
    queryKey: ['admin-system-job', request.jobId],
    queryFn: () => systemApi.job(request.jobId),
    refetchInterval: (q) => (['completed', 'failed', 'cancelled'].includes(q.state.data?.status) ? false : 2000),
  });
  if (job.isError) return <Alert tone="error">{apiErrorMessage(job.error)}</Alert>;

  const j = job.data;
  if (!j) return <p className="flex items-center gap-2 text-sm text-slate-600"><Spinner className="h-4 w-4" /> Checking the job…</p>;
  if (j.status === 'completed') {
    return request.live ? (
      <Alert tone="success" title="Accepted by the mail server">
        The test email to your account address was handed to the SMTP server. Check your inbox; it can take a few minutes and may land in spam. This does not confirm it arrived.
      </Alert>
    ) : (
      <Alert tone="warning" title="Processed, but not delivered">
        The {request.provider} email provider does not send real email{request.provider === 'console' ? ': the message was printed to the server log' : ''}. Configure SMTP in the server .env file (see .env.example) to send real email.
      </Alert>
    );
  }
  if (j.status === 'failed') {
    return (
      <Alert tone="error" title="The test email failed">
        {j.error ?? 'No error was recorded.'} Check the SMTP settings in the server .env file.
      </Alert>
    );
  }
  return (
    <p className="flex items-start gap-2 text-sm text-slate-700" role="status">
      <Spinner className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        {j.attempts > 0 ? `Attempt ${j.attempts} of ${j.maxAttempts} failed${j.error ? ` (${j.error})` : ''}; trying again.` : 'Queued. A background worker sends it within a few seconds.'} If it stays here, check that a worker is running.
      </span>
    </p>
  );
}
