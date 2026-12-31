/**
 * Prescription form for doctors. Safety warnings from the server (recorded allergies, current
 * medicines, duplicates) must be reviewed and explicitly acknowledged before issuing, and every
 * prescription needs the doctor's attestation.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useFieldArray } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, CheckboxField, Modal, SelectField, TextAreaField, TextField } from '../../components/ui/index.js';
import { apiErrorCode, apiErrorMessage } from '../../services/api.js';
import { prescriptionsApi } from '../../services/care.js';
import { applyServerErrors, errorAt } from '../../utils/validation.js';

const EMPTY_ITEM = { name: '', strength: '', form: '', dose: '', route: '', frequency: '', durationDays: '', asNeeded: false, quantity: '', instructions: '' };
const FORMS = ['tablet', 'capsule', 'syrup', 'suspension', 'injection', 'ointment', 'cream', 'drops', 'inhaler', 'other'];
const ROUTES = ['oral', 'topical', 'inhaled', 'eye', 'ear', 'nasal', 'IV', 'IM', 'SC', 'other'];

function toPayload(values) {
  return {
    items: values.items.map((i) => {
      const out = { name: i.name, dose: i.dose, frequency: i.frequency, asNeeded: Boolean(i.asNeeded) };
      for (const k of ['strength', 'form', 'route', 'quantity', 'instructions']) if (i[k]?.trim()) out[k] = i[k].trim();
      if (i.durationDays !== '' && i.durationDays != null) out.durationDays = Number(i.durationDays);
      return out;
    }),
    ...(values.notes?.trim() ? { notes: values.notes.trim() } : {}),
    validDays: Number(values.validDays),
    attest: values.attest === true,
    ...(values.reason !== undefined ? { reason: values.reason } : {}),
  };
}

export function PrescriptionForm({ initial, amend = false, onSubmit, submitting, serverError, warnings, onCancel }) {
  // The tick belongs to one set of warnings: when the server sends new ones, it is cleared.
  const [acknowledgedFor, setAcknowledgedFor] = useState(null);
  const acknowledged = Boolean(warnings) && acknowledgedFor === warnings;
  const { register, control, handleSubmit, setError, formState } = useServerForm({
    defaultValues: initial ?? { items: [EMPTY_ITEM], notes: '', validDays: 30, attest: false, ...(amend ? { reason: '' } : {}) },
  });
  const items = useFieldArray({ control, name: 'items' });
  const e = formState.errors;
  const submit = (values) => onSubmit(toPayload(values), { acknowledgeWarnings: acknowledged, setError });

  return (
    <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
      {items.fields.map((field, i) => (
        <fieldset key={field.id} className="rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-sm font-semibold">Medicine {i + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-4">
            <TextField className="sm:col-span-2" label="Medicine (generic name preferred)" required {...register(`items.${i}.name`, { required: 'Enter the medicine' })} error={errorAt(e, `items.${i}.name`)} />
            <TextField label="Strength" placeholder="e.g. 500 mg" {...register(`items.${i}.strength`)} />
            <SelectField label="Form" options={FORMS} placeholder="—" {...register(`items.${i}.form`)} />
            <TextField label="Dose" required placeholder="e.g. 1 tablet" {...register(`items.${i}.dose`, { required: 'Enter the dose' })} error={errorAt(e, `items.${i}.dose`)} />
            <TextField label="How often" required placeholder="e.g. twice daily after food" {...register(`items.${i}.frequency`, { required: 'Enter how often' })} error={errorAt(e, `items.${i}.frequency`)} />
            <SelectField label="Route" options={ROUTES} placeholder="—" {...register(`items.${i}.route`)} />
            <TextField label="Days" type="number" min="1" max="365" {...register(`items.${i}.durationDays`)} error={errorAt(e, `items.${i}.durationDays`)} />
            <TextField label="Quantity" placeholder="e.g. 10 tablets" {...register(`items.${i}.quantity`)} />
            <TextField className="sm:col-span-2" label="Instructions" {...register(`items.${i}.instructions`)} />
            <div className="flex items-end justify-between gap-2">
              <CheckboxField label="When needed (PRN)" {...register(`items.${i}.asNeeded`)} />
              {items.fields.length > 1 && <Button variant="ghost" icon={Trash2} aria-label={`Remove medicine ${i + 1}`} onClick={() => items.remove(i)} />}
            </div>
          </div>
        </fieldset>
      ))}
      <Button variant="secondary" size="sm" icon={Plus} onClick={() => items.append(EMPTY_ITEM)} disabled={items.fields.length >= 20}>Add medicine</Button>
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <TextAreaField label="Notes for the patient and pharmacist" rows={2} {...register('notes')} />
        <SelectField label="Valid for" options={[{ value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '180', label: '180 days' }]} {...register('validDays')} />
      </div>
      {amend && <TextAreaField label="Reason for the change (shown to the patient)" required rows={2} {...register('reason', { required: 'Explain why the prescription is being changed' })} error={e.reason?.message} />}

      {warnings?.length > 0 && (
        <Alert tone="warning" title="Please review before issuing">
          <ul className="list-disc pl-5">{warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
          <p className="mt-2 text-xs">These checks compare names only. They do not replace your clinical judgement or a full interaction check.</p>
          <CheckboxField className="mt-2" label="I have reviewed these warnings and still want to issue this prescription" checked={acknowledged} onChange={(ev) => setAcknowledgedFor(ev.target.checked ? warnings : null)} />
        </Alert>
      )}

      <CheckboxField
        label="I confirm that I have personally assessed this patient and that this prescription is my clinical decision."
        {...register('attest', { validate: (v) => v === true || 'You must confirm before issuing' })}
        error={e.attest?.message}
      />
      {serverError && <Alert tone="error">{serverError}</Alert>}
      <div className="flex justify-end gap-2">
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" loading={submitting} disabled={warnings?.length > 0 && !acknowledged}>{amend ? 'Issue new version' : 'Issue prescription'}</Button>
      </div>
    </form>
  );
}

/** Wraps PrescriptionForm with the create/amend API call and the warnings round-trip. */
const medicineKey = (items) => JSON.stringify(items.map((i) => i.name.trim().toLowerCase()));

function usePrescriptionSubmit(mutationFn, onDone) {
  // The warnings shown, and the medicines they were about. An acknowledgement is sent only while
  // the medicines are unchanged, so swapping one for another gets its own warnings checked.
  const [checked, setChecked] = useState(null);
  const warnings = checked?.warnings ?? null;
  const mutation = useMutation({ mutationFn, onSuccess: onDone });
  const submit = (payload, { acknowledgeWarnings, setError }) => {
    const key = medicineKey(payload.items);
    const sameMedicines = checked?.key === key;
    mutation.mutate(
      { ...payload, acknowledgeWarnings: Boolean(warnings?.length && acknowledgeWarnings && sameMedicines) },
      {
        onError: (err) => {
          if (apiErrorCode(err) === 'PRESCRIPTION_WARNINGS') setChecked({ key, warnings: err.response.data.error.details });
          else applyServerErrors(err, setError);
        },
      },
    );
  };
  const serverError = mutation.isError && apiErrorCode(mutation.error) !== 'PRESCRIPTION_WARNINGS' ? apiErrorMessage(mutation.error) : null;
  return { submit, warnings, submitting: mutation.isPending, serverError };
}

export function PrescriptionWriter({ appointmentId, onIssued }) {
  const queryClient = useQueryClient();
  const { submit, warnings, submitting, serverError } = usePrescriptionSubmit(
    (body) => prescriptionsApi.create(appointmentId, body),
    (p) => {
      queryClient.invalidateQueries({ queryKey: ['appointment-prescriptions', appointmentId] });
      onIssued?.(p);
    },
  );
  return <PrescriptionForm onSubmit={submit} warnings={warnings} submitting={submitting} serverError={serverError} />;
}

/** Amend / cancel buttons for the prescribing doctor. */
export function PrescriptionActions({ prescription: p }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState(null);
  const [reason, setReason] = useState('');
  const amend = usePrescriptionSubmit(
    (body) => prescriptionsApi.amend(p.id, body),
    (next) => {
      queryClient.invalidateQueries({ queryKey: ['prescription'] });
      setMode(null);
      navigate(`/doctor/prescriptions/${next.id}`);
    },
  );
  const revoke = useMutation({
    mutationFn: () => prescriptionsApi.revoke(p.id, { reason }),
    onSuccess: (data) => {
      queryClient.setQueryData(['prescription', p.id], { ...data, viewerRole: 'prescriber' });
      queryClient.invalidateQueries({ queryKey: ['appointment-prescriptions'] });
      setMode(null);
    },
  });
  const initial = {
    items: p.items.map((i) => ({ ...EMPTY_ITEM, ...Object.fromEntries(Object.entries(i).map(([k, v]) => [k, v ?? (k === 'asNeeded' ? false : '')])) })),
    notes: p.notes ?? '',
    validDays: 30,
    attest: false,
    reason: '',
  };
  return (
    <>
      <Button variant="secondary" onClick={() => setMode('amend')}>Amend</Button>
      <Button variant="ghost" className="text-red-700" onClick={() => setMode('revoke')}>Cancel prescription</Button>
      {mode === 'amend' && (
        <Modal open onClose={() => setMode(null)} title={`Amend ${p.referenceCode}`} description="A new version is issued; the current one is marked as superseded. Both stay in the history." size="xl">
          <PrescriptionForm amend initial={initial} onSubmit={amend.submit} warnings={amend.warnings} submitting={amend.submitting} serverError={amend.serverError} onCancel={() => setMode(null)} />
        </Modal>
      )}
      {mode === 'revoke' && (
        <Modal
          open
          onClose={() => setMode(null)}
          title="Cancel this prescription?"
          description="The patient is notified and the prescription can no longer be used."
          footer={
            <>
              <Button variant="secondary" onClick={() => setMode(null)}>Keep it</Button>
              <Button variant="danger" disabled={!reason.trim()} loading={revoke.isPending} onClick={() => revoke.mutate()}>Cancel prescription</Button>
            </>
          }
        >
          <TextAreaField label="Reason (shown to the patient)" required value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={500} />
          {revoke.isError && <Alert tone="error" className="mt-2">{apiErrorMessage(revoke.error)}</Alert>}
        </Modal>
      )}
    </>
  );
}
