/**
 * Set up or change reminders for one prescribed medicine.
 *
 * The doctor's instructions are shown read-only. When the prescribed frequency could be read
 * ("twice daily", "every 8 hours"...), the number of reminder times and the repeat are fixed to
 * match it; otherwise the patient sets the times their doctor or pharmacist gave them. Either way
 * the patient confirms the reminders follow the prescription. The server checks all of it again.
 */
import { useState } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { Alert, Button, CheckboxField, Modal, SelectField, TextField } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useMeta } from '../../hooks/useMeta.js';
import { useServerForm } from '../../hooks/useServerForm.js';
import { apiErrorMessage } from '../../services/api.js';
import { medicationsApi, medicineName, WEEKDAYS } from '../../services/medications.js';
import { formatDate, toDateInputValue } from '../../utils/format.js';

const FIELD_PATHS = ['times', 'everyDays', 'weekdays', 'startDate', 'confirmInstructions'];
const GRACE_OPTIONS = [30, 60, 120, 240].map((m) => ({ value: String(m), label: m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? '' : 's'}` }));
const REPEAT_OPTIONS = [
  { value: '1', label: 'Every day' },
  ...[2, 3, 7, 14].map((n) => ({ value: String(n), label: `Every ${n} days` })),
  { value: 'weekdays', label: 'On chosen days of the week' },
];

const isoWeekdayToday = () => {
  const d = new Date().getDay();
  return d === 0 ? 7 : d;
};

function addDays(isoDay, n) {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The prescriber's words, read-only. */
export function PrescribedInstructions({ medicine, instructions, prescription }) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      <p className="font-semibold text-slate-900">{medicineName(medicine)}{medicine.form ? ` · ${medicine.form}` : ''}</p>
      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        <dt className="text-slate-500">Dose</dt>
        <dd className="text-slate-900">{instructions.dose}</dd>
        <dt className="text-slate-500">How often</dt>
        <dd className="text-slate-900">{instructions.frequency}</dd>
        {instructions.durationDays && (
          <>
            <dt className="text-slate-500">For</dt>
            <dd className="text-slate-900">{instructions.durationDays} day{instructions.durationDays === 1 ? '' : 's'}</dd>
          </>
        )}
        {instructions.text && (
          <>
            <dt className="text-slate-500">Instructions</dt>
            <dd className="text-slate-900">{instructions.text}</dd>
          </>
        )}
      </dl>
      {prescription && (
        <p className="mt-2 text-xs text-slate-600">
          Prescribed by {prescription.prescriber} on {formatDate(prescription.issuedAt)} · {prescription.referenceCode} (version {prescription.version})
        </p>
      )}
    </div>
  );
}

function defaultsFor({ item, schedule, previous }) {
  const reminders = schedule?.reminders ?? previous?.reminders ?? { enabled: true, push: true, email: false, missedDoseAlert: true, graceMinutes: 60 };
  const freq = schedule?.frequency ?? item.frequency;
  let times = schedule?.times ?? freq.suggestedTimes ?? [];
  if (!schedule && previous && freq.dosesPerDay && previous.times.length === freq.dosesPerDay) times = previous.times;
  if (!times.length) times = ['08:00'];
  const everyDays = schedule?.everyDays ?? freq.everyDays ?? 1;
  const weekdays = schedule?.weekdays ?? (freq.kind === 'weekly' && freq.daysPerWeek === 1 ? [isoWeekdayToday()] : []);
  return {
    times: times.map((value) => ({ value })),
    repeat: weekdays.length || freq.kind === 'weekly' ? 'weekdays' : String(everyDays),
    weekdays: weekdays.map(String),
    startDate: schedule?.startDate ?? toDateInputValue(),
    enabled: reminders.enabled,
    push: reminders.push,
    email: reminders.email,
    missedDoseAlert: reminders.missedDoseAlert,
    graceMinutes: String(reminders.graceMinutes),
    confirmInstructions: false,
  };
}

/**
 * Props: `item` (a prescription medicine from the overview) to create reminders, or `schedule`
 * to edit them; `replaces` (an older schedule) when moving to an updated prescription.
 */
export function MedicationScheduleDialog({ item, schedule, replaces, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const meta = useMeta();
  const source = schedule ?? item;
  const freq = source.frequency;
  const asNeeded = (schedule?.mode ?? (freq.kind === 'as_needed' ? 'as_needed' : 'scheduled')) === 'as_needed';
  const fixedCount = ['daily', 'every_n_days', 'weekly'].includes(freq.kind) ? freq.dosesPerDay : null;
  const unrecognized = freq.kind === 'unrecognized';

  const { register, handleSubmit, control, formState } = useServerForm({ defaultValues: defaultsFor({ item, schedule, previous: replaces }) });
  const times = useFieldArray({ control, name: 'times' });
  const repeat = useWatch({ control, name: 'repeat' });
  const startDate = useWatch({ control, name: 'startDate' });
  const remindersOn = useWatch({ control, name: 'enabled' });
  const [serverErrors, setServerErrors] = useState({});

  const save = useMutation({
    mutationFn: (body) => (schedule ? medicationsApi.update(schedule.id, body) : medicationsApi.create(body)),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ['medications'] });
      onSaved?.(saved);
      onClose();
    },
    onError: (err) => {
      const grouped = {};
      for (const d of err?.response?.data?.error?.details ?? []) {
        const key = FIELD_PATHS.find((p) => d.path === p || d.path.startsWith(`${p}.`)) ?? 'general';
        (grouped[key] ??= []).push(d.message);
      }
      setServerErrors(grouped);
    },
  });

  const submit = (v) => {
    setServerErrors({});
    const weekdays = v.repeat === 'weekdays' ? (v.weekdays || []).map(Number) : [];
    const body = {
      times: asNeeded ? [] : v.times.map((t) => t.value),
      everyDays: v.repeat === 'weekdays' ? 1 : Number(v.repeat),
      weekdays,
      startDate: v.startDate || undefined,
      reminders: { enabled: v.enabled, push: v.push, email: v.email, missedDoseAlert: v.missedDoseAlert, graceMinutes: Number(v.graceMinutes) },
      confirmInstructions: v.confirmInstructions,
    };
    if (!schedule) Object.assign(body, { prescriptionId: item.prescription.id, itemIndex: item.itemIndex, ...(replaces ? { replaces: replaces.id } : {}) });
    save.mutate(body);
  };

  const fieldError = (path) => serverErrors[path]?.join(' ');
  const durationDays = source.instructions.durationDays;
  const endsOn = durationDays && startDate ? addDays(startDate, durationDays - 1) : null;
  const pushOnAccount = Boolean(user?.notificationPreferences?.push) && Boolean(meta.data?.features?.push);
  const title = schedule ? 'Change reminders' : replaces ? 'Set up reminders from the updated prescription' : asNeeded ? 'Track a “when needed” medicine' : 'Set up reminders';

  return (
    <Modal open onClose={onClose} title={title} size="lg">
      <form onSubmit={handleSubmit(submit)} className="space-y-5" noValidate>
        <PrescribedInstructions medicine={source.medicine} instructions={source.instructions} prescription={schedule?.prescription ?? item.prescription} />

        {asNeeded ? (
          <Alert tone="info">
            This medicine is taken only when needed, so it has no timed reminders. You can record each dose you take to keep a history. Follow the limits in your prescription.
          </Alert>
        ) : unrecognized ? (
          <Alert tone="warning">
            We could not read “{source.instructions.frequency}” automatically. Set the times your doctor or pharmacist told you. If you are not sure, ask them before setting reminders.
          </Alert>
        ) : (
          <p className="text-sm text-slate-700">
            Your prescription says <strong>{freq.label}</strong>. Choose the clock time{fixedCount === 1 ? '' : 's'} that suit{fixedCount === 1 ? 's' : ''} your day.
          </p>
        )}

        {!asNeeded && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-800">Reminder times</legend>
            <div className="flex flex-wrap items-end gap-3">
              {times.fields.map((field, i) => (
                <div key={field.id} className="flex items-end gap-1">
                  <TextField type="time" label={`Time ${i + 1}`} required className="w-32" {...register(`times.${i}.value`, { required: true })} />
                  {!fixedCount && times.fields.length > 1 && (
                    <Button variant="secondary" size="sm" icon={X} aria-label={`Remove time ${i + 1}`} onClick={() => times.remove(i)} />
                  )}
                </div>
              ))}
              {!fixedCount && times.fields.length < 6 && (
                <Button variant="secondary" size="sm" icon={Plus} onClick={() => times.append({ value: '12:00' })}>Add a time</Button>
              )}
            </div>
            {fieldError('times') && <p className="text-xs font-medium text-red-700" role="alert">{fieldError('times')}</p>}
            <p className="text-xs text-slate-500">Times are in your account’s time zone ({user?.timezone ?? 'Asia/Kathmandu'}).</p>
          </fieldset>
        )}

        {!asNeeded && (unrecognized || freq.kind === 'weekly') && (
          <div className="space-y-3">
            {unrecognized && <SelectField label="Repeat" options={REPEAT_OPTIONS} error={fieldError('everyDays')} {...register('repeat')} />}
            {repeat === 'weekdays' && (
              <fieldset>
                <legend className="text-sm font-medium text-slate-800">
                  Days of the week{freq.kind === 'weekly' ? ` (choose ${freq.daysPerWeek})` : ''}
                </legend>
                <div className="mt-1 flex flex-wrap gap-3">
                  {WEEKDAYS.map((d) => (
                    <label key={d.value} className="inline-flex items-center gap-1.5 text-sm">
                      <input type="checkbox" value={String(d.value)} className="h-4 w-4 rounded border-slate-300 text-brand-700" {...register('weekdays')} />
                      <span aria-hidden="true">{d.short}</span>
                      <span className="sr-only">{d.label}</span>
                    </label>
                  ))}
                </div>
                {fieldError('weekdays') && <p className="mt-1 text-xs font-medium text-red-700" role="alert">{fieldError('weekdays')}</p>}
              </fieldset>
            )}
          </div>
        )}

        <TextField
          type="date"
          label="First day"
          hint={endsOn ? `The course ends on ${formatDate(`${endsOn}T12:00:00Z`)} (${durationDays} days).` : 'The day you started, or will start, this medicine.'}
          error={fieldError('startDate')}
          className="max-w-xs"
          {...register('startDate')}
        />

        {!asNeeded && (
          <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-800">Reminders</legend>
            <CheckboxField label="Remind me at these times" hint="Reminders always appear in your notifications in the app." {...register('enabled')} />
            {remindersOn && (
              <>
                <CheckboxField
                  label="Also send to my devices (browser push)"
                  hint={pushOnAccount ? 'Lock-screen messages only say “Reminder”, unless you chose to show details in account settings.' : 'Browser push is not turned on for your account. You can turn it on in account settings.'}
                  {...register('push')}
                />
                <CheckboxField label="Also send an email" hint="Emails only say “Reminder”, unless you chose to show details." {...register('email')} />
                <CheckboxField label="Tell me when a dose has not been marked as taken" {...register('missedDoseAlert')} />
                <SelectField label="Count a dose as not taken after" options={GRACE_OPTIONS} className="max-w-xs" {...register('graceMinutes')} />
              </>
            )}
          </fieldset>
        )}

        <CheckboxField
          label={asNeeded ? 'I will take this medicine only as my prescription says.' : 'These reminders follow my prescription. I will not change a dose or time without asking my doctor or pharmacist.'}
          error={fieldError('confirmInstructions') ?? formState.errors.confirmInstructions?.message}
          {...register('confirmInstructions', { required: 'Please confirm before saving.' })}
        />

        {(serverErrors.general || (save.isError && !Object.keys(serverErrors).length)) && (
          <Alert tone="error">{serverErrors.general?.join(' ') ?? apiErrorMessage(save.error)}</Alert>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{schedule ? 'Save changes' : asNeeded ? 'Start tracking' : 'Set reminders'}</Button>
        </div>
      </form>
    </Modal>
  );
}
