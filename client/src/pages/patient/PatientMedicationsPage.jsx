/**
 * Medications: today's doses, the medicines from the patient's prescriptions with their
 * reminders, and the dose history. Reminders follow the prescription; the page never suggests
 * changing a dose or taking extra doses.
 */
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CheckCircle2, Pause, Pencil, Pill, Play, Plus, Square, Trash2, Undo2 } from 'lucide-react';
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, Tabs, TextField } from '../../components/ui/index.js';
import { DOSE_ICON, DoseStatus } from '../../components/care/DoseStatus.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { DOSE_STATUS, medicationsApi, medicineName, SCHEDULE_STATUS, WEEKDAYS } from '../../services/medications.js';
import { formatDate, formatDateTime, formatRelative, formatTime } from '../../utils/format.js';
import { MedicationScheduleDialog } from './MedicationScheduleDialog.jsx';

const SCHEDULE_TONE = { active: 'green', paused: 'amber', completed: 'slate', stopped: 'slate' };

function repeatLabel(s) {
  if (s.mode === 'as_needed') return 'When needed';
  const times = s.times.join(', ');
  if (s.weekdays?.length) return `${times} on ${s.weekdays.map((d) => WEEKDAYS[d - 1].short).join(', ')}`;
  if (s.everyDays > 1) return `${times} every ${s.everyDays} days`;
  return `${times} every day`;
}

const day = (iso) => (iso ? formatDate(`${iso}T12:00:00Z`) : null);

export default function PatientMedicationsPage() {
  useDocumentTitle('Medications');
  const [tab, setTab] = useState('today');
  const [dialog, setDialog] = useState(null); // { item } | { schedule } | { item, replaces }
  const overview = useQuery({ queryKey: ['medications', 'overview'], queryFn: medicationsApi.overview });

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Medications"
        description="Reminders for the medicines your doctor prescribed. They help you follow your prescription; they do not replace it."
      />
      <Alert tone="info" className="mb-4">
        Never change a dose, take extra doses or stop a medicine because of a reminder. If you are unsure, ask your doctor or pharmacist.
      </Alert>
      <Tabs
        label="Medication sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'today', label: 'Today' },
          { key: 'medicines', label: 'My medicines' },
          { key: 'history', label: 'Dose history' },
        ]}
      />
      {tab === 'today' && <TodayTab onOpenMedicines={() => setTab('medicines')} />}
      {tab === 'medicines' && <MedicinesTab overview={overview} onOpen={setDialog} />}
      {tab === 'history' && <HistoryTab schedules={overview.data?.schedules ?? []} />}
      {dialog && <MedicationScheduleDialog {...dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

// ----- Today -----

function TodayTab({ onOpenMedicines }) {
  const queryClient = useQueryClient();
  const today = useQuery({ queryKey: ['medications', 'today'], queryFn: medicationsApi.today, refetchInterval: 60_000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['medications'] });
  const record = useMutation({ mutationFn: ({ scheduleId, scheduledFor, status }) => medicationsApi.recordDose(scheduleId, { scheduledFor, status }), onSuccess: refresh });
  const undo = useMutation({ mutationFn: medicationsApi.undoDose, onSuccess: refresh });

  if (today.isPending) return <LoadingBlock />;
  if (today.isError) return <ErrorState error={today.error} onRetry={today.refetch} />;
  const { doses, asNeeded, date } = today.data;
  const busy = (key) => (record.isPending && record.variables?.key === key) || (undo.isPending && undo.variables === key);

  return (
    <div className="space-y-6">
      {(record.isError || undo.isError) && <Alert tone="error">{apiErrorMessage(record.error ?? undo.error)}</Alert>}
      <Card title={`Today, ${formatDate(`${date}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' })}`} bodyClassName="p-0">
        {doses.length ? (
          <ul className="divide-y divide-slate-100">
            {doses.map((d) => {
              const key = `${d.scheduleId}:${d.scheduledFor}`;
              const answered = d.status === 'taken' || d.status === 'skipped';
              return (
                <li key={key} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <time dateTime={d.scheduledFor} className="w-14 text-lg font-semibold tabular-nums text-slate-900">{d.time}</time>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{medicineName(d.medicine)}</p>
                    <p className="text-sm text-slate-600">{d.dose}{d.instructions ? ` · ${d.instructions}` : ''}</p>
                    {d.status === 'taken' && d.takenAt && <p className="text-xs text-slate-500">Taken at {formatTime(d.takenAt)}</p>}
                  </div>
                  <DoseStatus status={d.status} />
                  <div className="flex gap-2">
                    {answered ? (
                      <Button variant="secondary" size="sm" icon={Undo2} loading={busy(d.doseId)} onClick={() => undo.mutate(d.doseId)} aria-label={`Undo ${DOSE_STATUS[d.status].label.toLowerCase()} for ${medicineName(d.medicine)} at ${d.time}`}>
                        Undo
                      </Button>
                    ) : d.canRecord ? (
                      <>
                        <Button size="sm" icon={CheckCircle2} loading={busy(key)} onClick={() => record.mutate({ key, scheduleId: d.scheduleId, scheduledFor: d.scheduledFor, status: 'taken' })} aria-label={`Mark ${medicineName(d.medicine)} at ${d.time} as taken`}>
                          Taken
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => record.mutate({ key, scheduleId: d.scheduleId, scheduledFor: d.scheduledFor, status: 'skipped' })} aria-label={`Mark ${medicineName(d.medicine)} at ${d.time} as skipped`}>
                          Skip
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="p-5">
            <EmptyState icon={AlarmClock} title="No doses scheduled today" description="Set up reminders from your prescriptions to see your doses here." action={<Button variant="secondary" onClick={onOpenMedicines}>Open my medicines</Button>} />
          </div>
        )}
      </Card>
      {doses.some((d) => d.status === 'missed') && (
        <Alert tone="warning" title="Some doses were not marked as taken">
          If you missed a dose, check the medicine’s leaflet or ask your pharmacist or doctor what to do. Do not change your dose or schedule on your own.
        </Alert>
      )}
      {asNeeded.length > 0 && (
        <Card title="When needed" description="These medicines have no fixed times. Record a dose when you take one." bodyClassName="p-0">
          <ul className="divide-y divide-slate-100">
            {asNeeded.map((m) => (
              <li key={m.scheduleId} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{medicineName(m.medicine)}</p>
                  <p className="text-sm text-slate-600">{m.dose} · {m.frequency}{m.instructions ? ` · ${m.instructions}` : ''}</p>
                  <p className="text-xs text-slate-500">
                    {m.lastTakenAt ? `Last recorded ${formatRelative(m.lastTakenAt)}` : 'No doses recorded yet'} · {m.takenLast24h} in the last 24 hours
                  </p>
                </div>
                <Button variant="secondary" size="sm" icon={Plus} loading={busy(m.scheduleId)} onClick={() => record.mutate({ key: m.scheduleId, scheduleId: m.scheduleId, status: 'taken' })} aria-label={`Record a dose of ${medicineName(m.medicine)} taken now`}>
                  Record a dose now
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

// ----- My medicines -----

function MedicinesTab({ overview, onOpen }) {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(null); // { action: 'stop' | 'delete', schedule }
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['medications'] });
  const act = useMutation({
    mutationFn: ({ action, id }) => (action === 'delete' ? medicationsApi.remove(id) : medicationsApi[action](id)),
    onSuccess: () => {
      setConfirm(null);
      refresh();
    },
  });

  if (overview.isPending) return <LoadingBlock />;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={overview.refetch} />;
  const { schedules, prescriptionItems } = overview.data;
  const current = schedules.filter((s) => s.status === 'active' || s.status === 'paused');
  const past = schedules.filter((s) => s.status === 'completed' || s.status === 'stopped');
  const toSetUp = prescriptionItems.filter((i) => !i.scheduleId);

  const replacementFor = (s) =>
    prescriptionItems.find((i) => i.prescription.referenceCode === s.prescription.referenceCode && i.prescription.version > s.prescription.version && i.medicine.name.toLowerCase() === s.medicine.name.toLowerCase() && !i.scheduleId) ??
    null;

  return (
    <div className="space-y-6">
      {act.isError && <Alert tone="error">{apiErrorMessage(act.error)}</Alert>}
      <Card title="Your reminders" bodyClassName="p-0">
        {current.length ? (
          <ul className="divide-y divide-slate-100">
            {current.map((s) => {
              const replacement = s.pausedReason === 'prescription_updated' ? replacementFor(s) : null;
              return (
                <li key={s.id} className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <Pill className="mt-0.5 h-5 w-5 text-brand-700" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900">{medicineName(s.medicine)}</p>
                      <p className="text-sm text-slate-600">{s.instructions.dose} · {s.instructions.frequency}</p>
                      <p className="text-sm text-slate-700">{repeatLabel(s)}</p>
                      <p className="text-xs text-slate-500">
                        {day(s.startDate)}{s.endDate ? ` to ${day(s.endDate)}` : ''}
                        {s.nextDoseAt ? ` · Next: ${formatDateTime(s.nextDoseAt)}` : ''}
                        {s.mode === 'scheduled' && !s.reminders.enabled ? ' · Reminders off' : ''}
                      </p>
                    </div>
                    <Badge tone={SCHEDULE_TONE[s.status]}>{SCHEDULE_STATUS[s.status]}</Badge>
                  </div>
                  {s.pausedReason === 'prescription_updated' && (
                    <Alert
                      tone="warning"
                      title="Your doctor updated this prescription"
                      action={replacement && <Button size="sm" onClick={() => onOpen({ item: replacement, replaces: s })}>Set up from the new version</Button>}
                    >
                      These reminders are paused so they do not follow old instructions.{replacement ? '' : ' Open your prescriptions to see the new version.'}
                    </Alert>
                  )}
                  <div className="flex flex-wrap gap-2 pl-8">
                    {s.pausedReason !== 'prescription_updated' && (
                      <Button variant="secondary" size="sm" icon={Pencil} onClick={() => onOpen({ schedule: s })} aria-label={`Change reminders for ${medicineName(s.medicine)}`}>Change</Button>
                    )}
                    {s.status === 'active' && (
                      <Button variant="secondary" size="sm" icon={Pause} loading={act.isPending && act.variables?.id === s.id && act.variables?.action === 'pause'} onClick={() => act.mutate({ action: 'pause', id: s.id })} aria-label={`Pause reminders for ${medicineName(s.medicine)}`}>Pause</Button>
                    )}
                    {s.status === 'paused' && s.pausedReason === 'patient' && (
                      <Button variant="secondary" size="sm" icon={Play} loading={act.isPending && act.variables?.id === s.id && act.variables?.action === 'resume'} onClick={() => act.mutate({ action: 'resume', id: s.id })} aria-label={`Resume reminders for ${medicineName(s.medicine)}`}>Resume</Button>
                    )}
                    <Button variant="secondary" size="sm" icon={Square} onClick={() => setConfirm({ action: 'stop', schedule: s })} aria-label={`Stop reminders for ${medicineName(s.medicine)}`}>Stop</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="p-5">
            <EmptyState icon={AlarmClock} title="No reminders yet" description="Choose a medicine from your prescriptions below to set up reminders." />
          </div>
        )}
      </Card>

      <Card title="From your prescriptions" description="Medicines from your current prescriptions that have no reminders yet." bodyClassName="p-0">
        {toSetUp.length ? (
          <ul className="divide-y divide-slate-100">
            {toSetUp.map((i) => (
              <li key={`${i.prescription.id}:${i.itemIndex}`} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{medicineName(i.medicine)}</p>
                  <p className="text-sm text-slate-600">{i.instructions.dose} · {i.instructions.frequency}{i.instructions.durationDays ? ` · ${i.instructions.durationDays} days` : ''}</p>
                  <p className="text-xs text-slate-500">{i.prescription.prescriber} · {formatDate(i.prescription.issuedAt)} · {i.prescription.referenceCode}</p>
                </div>
                {i.canSetReminders ? (
                  <Button size="sm" icon={i.frequency.kind === 'as_needed' ? Plus : AlarmClock} onClick={() => onOpen({ item: i })} aria-label={`${i.frequency.kind === 'as_needed' ? 'Track' : 'Set up reminders for'} ${medicineName(i.medicine)}`}>
                    {i.frequency.kind === 'as_needed' ? 'Track doses' : 'Set up reminders'}
                  </Button>
                ) : (
                  <span className="text-sm text-slate-500">A single dose, so no reminders</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-slate-600">Nothing to set up. New prescriptions from your doctor appear here.</p>
        )}
      </Card>

      {past.length > 0 && (
        <Card title="Finished and stopped" bodyClassName="p-0">
          <ul className="divide-y divide-slate-100">
            {past.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900">{medicineName(s.medicine)}</p>
                  <p className="text-xs text-slate-500">
                    {day(s.startDate)}{s.endDate ? ` to ${day(s.endDate)}` : ''}
                    {s.stoppedReason === 'prescription_revoked' ? ' · Stopped because your doctor cancelled the prescription' : s.stoppedReason === 'replaced' ? ' · Replaced by reminders for the updated prescription' : ''}
                  </p>
                </div>
                <Badge tone={SCHEDULE_TONE[s.status]}>{SCHEDULE_STATUS[s.status]}</Badge>
                <Button variant="secondary" size="sm" icon={Trash2} onClick={() => setConfirm({ action: 'delete', schedule: s })} aria-label={`Delete reminders and history for ${medicineName(s.medicine)}`}>Delete</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => act.mutate({ action: confirm.action, id: confirm.schedule.id })}
        loading={act.isPending}
        title={confirm?.action === 'delete' ? 'Delete reminders and dose history?' : 'Stop these reminders?'}
        confirmLabel={confirm?.action === 'delete' ? 'Delete' : 'Stop reminders'}
        message={
          confirm?.action === 'delete'
            ? `The reminders and dose history for ${confirm && medicineName(confirm.schedule.medicine)} will be deleted. Your prescription is not affected.`
            : `You will get no more reminders for ${confirm && medicineName(confirm.schedule.medicine)}. Stopping reminders does not mean you should stop the medicine — ask your doctor before stopping a medicine.`
        }
      />
    </div>
  );
}

// ----- History -----

function HistoryTab({ schedules }) {
  const [filters, setFilters] = useState({ scheduleId: '', status: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const params = Object.fromEntries(Object.entries({ ...filters, page }).filter(([, v]) => v !== ''));
  const history = useQuery({ queryKey: ['medications', 'history', params], queryFn: () => medicationsApi.history(params), placeholderData: keepPreviousData });
  const set = (key) => (e) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    setPage(1);
  };
  const totals = history.data?.meta?.totals;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField label="Medicine" placeholder="All medicines" value={filters.scheduleId} onChange={set('scheduleId')} options={schedules.map((s) => ({ value: s.id, label: medicineName(s.medicine) }))} />
        <SelectField label="Status" placeholder="Any status" value={filters.status} onChange={set('status')} options={['taken', 'skipped', 'missed', 'due'].map((s) => ({ value: s, label: DOSE_STATUS[s].label }))} />
        <TextField type="date" label="From" value={filters.from} onChange={set('from')} />
        <TextField type="date" label="To" value={filters.to} onChange={set('to')} />
      </div>
      {totals && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700" aria-live="polite">
          {['taken', 'skipped', 'missed', 'due'].map((s) => {
            const Icon = DOSE_ICON[s];
            return (
              <span key={s} className="inline-flex items-center gap-1">
                <Icon className="h-4 w-4 text-slate-500" aria-hidden="true" />
                {DOSE_STATUS[s].label}: <strong className="tabular-nums">{totals[s]}</strong>
              </span>
            );
          })}
        </p>
      )}
      {history.isPending && <LoadingBlock />}
      {history.isError && <ErrorState error={history.error} onRetry={history.refetch} />}
      {history.data && (
        <div className={history.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
          <DataTable
            caption="Dose history"
            rows={history.data.items}
            empty={<EmptyState icon={AlarmClock} title="No doses recorded" description="Doses appear here once they are due or recorded." />}
            columns={[
              { key: 'at', header: 'Dose time', render: (d) => formatDateTime(d.at) },
              { key: 'medicine', header: 'Medicine', render: (d) => (d.medicine ? <><span className="font-medium">{medicineName(d.medicine)}</span><span className="block text-xs text-slate-500">{d.dose}</span></> : '—') },
              { key: 'status', header: 'Status', render: (d) => <DoseStatus status={d.status} /> },
              { key: 'takenAt', header: 'Taken at', render: (d) => (d.takenAt ? formatDateTime(d.takenAt) : '—') },
              {
                key: 'reminder',
                header: 'Reminder',
                render: (d) =>
                  d.reminder ? (
                    <span className="text-xs text-slate-600">
                      Sent {formatTime(d.reminder.sentAt)}
                      {d.reminder.push && d.reminder.push !== 'not_requested' ? ` · push ${d.reminder.push}` : ''}
                      {d.reminder.email && d.reminder.email !== 'not_requested' ? ` · email ${d.reminder.email}` : ''}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">{d.scheduledFor ? 'None sent' : 'Recorded by you'}</span>
                  ),
              },
              { key: 'note', header: 'Note', render: (d) => d.note ?? '' },
            ]}
          />
          <Pagination meta={history.data.meta} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
