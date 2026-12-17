import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, TextAreaField, TextField } from '../../components/ui/index.js';
import { apiErrorMessage } from '../../services/api.js';
import { consultationsApi } from '../../services/care.js';
import { formatDateTime, toDateInputValue } from '../../utils/format.js';
import { applyServerErrors, errorAt } from '../../utils/validation.js';

const VITALS = [
  ['bpSystolic', 'BP systolic', 'mmHg'],
  ['bpDiastolic', 'BP diastolic', 'mmHg'],
  ['pulse', 'Pulse', '/min'],
  ['temperatureC', 'Temperature', '°C'],
  ['respiratoryRate', 'Resp. rate', '/min'],
  ['spo2', 'SpO₂', '%'],
  ['weightKg', 'Weight', 'kg'],
  ['heightCm', 'Height', 'cm'],
];
const TEXT_FIELDS = [
  ['chiefComplaint', 'Reason for visit / chief complaint', 2],
  ['history', 'History', 4],
  ['examination', 'Examination', 4],
  ['assessment', 'Your assessment (clinical impression)', 3],
  ['plan', 'Plan', 3],
  ['advice', 'Advice for the patient (they will see this)', 3],
];

function toForm(c) {
  return {
    ...Object.fromEntries(TEXT_FIELDS.map(([k]) => [k, c?.[k] ?? ''])),
    vitals: Object.fromEntries(VITALS.map(([k]) => [k, c?.vitals?.[k] ?? ''])),
    followUpDate: c?.followUpDate ? toDateInputValue(c.followUpDate) : '',
    amendmentReason: '',
  };
}

export function ConsultationEditor({ appointmentId, consultation }) {
  const queryClient = useQueryClient();
  const finalized = consultation?.status === 'finalized';
  const { register, handleSubmit, setError, reset, formState } = useServerForm({ defaultValues: toForm(consultation) });
  const onSaved = (data) => {
    queryClient.setQueryData(['consultation', appointmentId], data);
    queryClient.invalidateQueries({ queryKey: ['appointment', appointmentId] });
    reset(toForm(data));
  };
  const save = useMutation({ mutationFn: (body) => consultationsApi.save(appointmentId, body), onSuccess: onSaved });
  const finalize = useMutation({ mutationFn: () => consultationsApi.finalize(appointmentId), onSuccess: onSaved });
  const e = formState.errors;

  const submit = (v) => {
    const vitals = Object.fromEntries(Object.entries(v.vitals).filter(([, x]) => x !== '' && x != null).map(([k, x]) => [k, Number(x)]));
    const body = { ...Object.fromEntries(TEXT_FIELDS.map(([k]) => [k, v[k]])), followUpDate: v.followUpDate, ...(Object.keys(vitals).length ? { vitals } : {}) };
    if (finalized) body.amendmentReason = v.amendmentReason;
    save.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };

  return (
    <Card
      title="Visit notes"
      description={finalized ? `Finalised ${formatDateTime(consultation.finalizedAt)}. Changes are kept as amendments.` : 'Drafts are visible only to you. The patient sees the notes once you finalise them.'}
      actions={<Badge tone={finalized ? 'green' : 'slate'}>{finalized ? 'Finalised' : consultation ? 'Draft' : 'Not started'}</Badge>}
    >
      <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Vital signs</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {VITALS.map(([k, label, unit]) => (
              <TextField key={k} label={`${label} (${unit})`} type="number" step="any" {...register(`vitals.${k}`)} error={errorAt(e, `vitals.${k}`)} />
            ))}
          </div>
        </fieldset>
        {TEXT_FIELDS.map(([k, label, rows]) => (
          <TextAreaField key={k} label={label} rows={rows} {...register(k)} error={errorAt(e, k)} />
        ))}
        <TextField label="Follow-up date" type="date" min={toDateInputValue()} className="max-w-xs" {...register('followUpDate')} error={e.followUpDate?.message} />
        {finalized && <TextAreaField label="Reason for amending (required)" rows={2} {...register('amendmentReason', { required: 'Explain why the finalised notes are changing' })} error={e.amendmentReason?.message} />}
        {(save.isError || finalize.isError) && <Alert tone="error">{apiErrorMessage(save.error ?? finalize.error)}</Alert>}
        {/* Always mounted, so screen readers announce the change; the editor stays mounted across saves (it resets its own form). */}
        <p className={save.isSuccess && !formState.isDirty ? 'text-sm text-emerald-700' : 'sr-only'} role="status">{save.isSuccess && !formState.isDirty ? 'Saved.' : ''}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" variant={finalized ? 'primary' : 'secondary'} loading={save.isPending} disabled={!formState.isDirty}>{finalized ? 'Save amendment' : 'Save draft'}</Button>
          {consultation && !finalized && <Button loading={finalize.isPending} disabled={formState.isDirty} onClick={() => finalize.mutate()}>Finalise and share with patient</Button>}
        </div>
      </form>
    </Card>
  );
}
