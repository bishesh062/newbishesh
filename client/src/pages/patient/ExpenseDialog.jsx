/**
 * Add or edit one expense: category, amount, date, description, where it was spent, optional
 * links to the patient's own appointment, prescription or a medicine, and a receipt.
 */
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Paperclip, Search, Trash2, X } from 'lucide-react';
import { Alert, Button, Modal, SelectField, TextAreaField, TextField } from '../../components/ui/index.js';
import { FileInputButton } from '../../components/common/FileInputButton.jsx';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { apiErrorMessage, apiFieldErrors } from '../../services/api.js';
import { appointmentsApi, prescriptionsApi } from '../../services/care.js';
import { expensesApi } from '../../services/expenses.js';
import { medicinesApi } from '../../services/pharmacy.js';
import { openPrivateFile } from '../../services/organizations.js';
import { formatDate, formatNPR, toDateInputValue } from '../../utils/format.js';

const RECEIPT_TYPES = 'application/pdf,image/jpeg,image/png,image/webp';
const FIELDS = ['category', 'amount', 'date', 'description', 'providerName', 'appointmentId', 'prescriptionId'];

function appointmentLabel(a) {
  const doctor = a.doctor?.displayName ?? a.doctorName;
  return [formatDate(a.startAt), doctor, a.referenceCode].filter(Boolean).join(' · ');
}

function prescriptionLabel(p) {
  return [p.referenceCode, p.issuedAt && `issued ${formatDate(p.issuedAt)}`, p.doctor?.displayName].filter(Boolean).join(' · ');
}

/** The patient's appointments and prescriptions to link to, plus the ones already linked. */
function useLinkOptions(expense) {
  const past = useQuery({ queryKey: ['my-appointments', 'past', 'expense-links'], queryFn: () => appointmentsApi.mine({ scope: 'past', limit: 50 }) });
  const upcoming = useQuery({ queryKey: ['my-appointments', 'upcoming', 'expense-links'], queryFn: () => appointmentsApi.mine({ scope: 'upcoming', limit: 20 }) });
  const prescriptions = useQuery({ queryKey: ['my-prescriptions', 'expense-links'], queryFn: () => prescriptionsApi.mine({ limit: 50 }) });

  const appointments = [...(upcoming.data?.items ?? []), ...(past.data?.items ?? [])];
  if (expense?.appointment && !appointments.some((a) => a.id === expense.appointment.id)) appointments.push(expense.appointment);
  const rx = [...(prescriptions.data?.items ?? [])];
  if (expense?.prescription && !rx.some((p) => p.id === expense.prescription.id)) rx.push(expense.prescription);
  return {
    appointmentOptions: appointments.map((a) => ({ value: a.id, label: appointmentLabel(a) })),
    prescriptionOptions: rx.map((p) => ({ value: p.id, label: prescriptionLabel(p) })),
    loading: past.isPending || upcoming.isPending || prescriptions.isPending,
  };
}

function MedicinePicker({ value, onChange, error }) {
  const [q, setQ] = useState('');
  const term = useDebounce(q.trim());
  const results = useQuery({ queryKey: ['medicine-search', term], queryFn: () => medicinesApi.search({ q: term, limit: 6 }), enabled: term.length >= 2 });
  if (value) {
    return (
      <div>
        <p className="text-sm font-medium text-slate-800">Medicine</p>
        <p className="mt-1 inline-flex items-center gap-2 rounded-md bg-slate-100 px-2.5 py-1 text-sm text-slate-900">
          {value.name}
          <button type="button" className="rounded p-0.5 text-slate-500 hover:bg-slate-200" onClick={() => onChange(null)} aria-label={`Remove the link to ${value.name}`}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </p>
        {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
      </div>
    );
  }
  return (
    <div>
      <TextField label="Medicine (optional)" hint="Search the medicine database by name or brand." value={q} onChange={(e) => setQ(e.target.value)} error={error} />
      {term.length >= 2 && (
        <div className="mt-1 rounded-md border border-slate-200" aria-live="polite">
          {results.isPending && <p className="px-3 py-2 text-sm text-slate-500">Searching…</p>}
          {results.isError && <p className="px-3 py-2 text-sm text-red-700">{apiErrorMessage(results.error)}</p>}
          {results.data && results.data.items.length === 0 && <p className="px-3 py-2 text-sm text-slate-600">No medicine found.</p>}
          {results.data?.items.map((m) => (
            <button key={m.id} type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { onChange({ id: m.id, name: m.name }); setQ(''); }}>
              <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              {m.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ReceiptControls({ expense, pendingFile, onPendingFile }) {
  const queryClient = useQueryClient();
  const [receipt, setReceipt] = useState(expense?.receipt ?? null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['expenses'] });
  const upload = useMutation({ mutationFn: (file) => expensesApi.uploadReceipt(expense.id, file), onSuccess: (e) => { setReceipt(e.receipt); refresh(); } });
  const remove = useMutation({ mutationFn: () => expensesApi.removeReceipt(expense.id), onSuccess: () => { setReceipt(null); refresh(); } });
  const error = upload.error ?? remove.error;

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-800">Receipt (optional)</legend>
      <p className="text-xs text-slate-500">A photo or PDF of the bill. Only you can open it.</p>
      {expense && receipt ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon={FileText} onClick={() => openPrivateFile(receipt.url)}>View receipt</Button>
          <FileInputButton label="Replace" accept={RECEIPT_TYPES} onFile={(f) => upload.mutate(f)} loading={upload.isPending} />
          <Button size="sm" variant="ghost" icon={Trash2} loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>
        </div>
      ) : expense ? (
        <FileInputButton label="Attach receipt" icon={Paperclip} accept={RECEIPT_TYPES} onFile={(f) => upload.mutate(f)} loading={upload.isPending} />
      ) : pendingFile ? (
        <p className="inline-flex items-center gap-2 text-sm text-slate-800">
          <Paperclip className="h-4 w-4 text-slate-500" aria-hidden="true" />
          {pendingFile.name}
          <button type="button" className="rounded p-0.5 text-slate-500 hover:bg-slate-100" onClick={() => onPendingFile(null)} aria-label="Do not attach this file">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </p>
      ) : (
        <FileInputButton label="Attach receipt" icon={Paperclip} accept={RECEIPT_TYPES} onFile={onPendingFile} />
      )}
      {error && <p role="alert" className="text-sm text-red-700">{apiErrorMessage(error)}</p>}
    </fieldset>
  );
}

export function ExpenseDialog({ expense, categories, onClose }) {
  const queryClient = useQueryClient();
  const today = toDateInputValue();
  const { register, handleSubmit, setError, control, formState } = useServerForm({
    defaultValues: {
      category: expense?.category ?? '',
      amount: expense?.amount ?? '',
      date: expense?.date ?? today,
      description: expense?.description ?? '',
      providerName: expense?.providerName ?? '',
      appointmentId: expense?.appointment?.id ?? '',
      prescriptionId: expense?.prescription?.id ?? '',
    },
  });
  const category = useWatch({ control, name: 'category' });
  const [medicine, setMedicine] = useState(expense?.medicine ?? null);
  const [medicineError, setMedicineError] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [receiptFailed, setReceiptFailed] = useState(null);
  const links = useLinkOptions(expense);
  const e = formState.errors;

  const save = useMutation({
    mutationFn: async (body) => {
      const saved = expense ? await expensesApi.update(expense.id, body) : await expensesApi.create(body);
      if (!expense && pendingFile) {
        try {
          await expensesApi.uploadReceipt(saved.id, pendingFile);
        } catch (err) {
          return { saved, receiptError: err };
        }
      }
      return { saved };
    },
    onSuccess: ({ receiptError }) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      // The expense is saved; keep the dialog open only to explain a receipt that did not upload.
      if (receiptError) setReceiptFailed(apiErrorMessage(receiptError));
      else onClose();
    },
    onError: (err) => {
      for (const [path, message] of Object.entries(apiFieldErrors(err))) {
        if (path === 'medicineId') setMedicineError(message);
        else if (FIELDS.includes(path)) setError(path, { type: 'server', message });
      }
    },
  });

  const submit = (v) => {
    setMedicineError(null);
    save.mutate({
      category: v.category,
      amount: Number(v.amount),
      date: v.date,
      description: v.description,
      providerName: v.providerName,
      appointmentId: v.appointmentId || null,
      prescriptionId: v.prescriptionId || null,
      medicineId: v.category === 'medicines' && medicine ? medicine.id : null,
    });
  };

  if (receiptFailed) {
    return (
      <Modal open onClose={onClose} title="Expense saved" size="sm" footer={<Button onClick={onClose}>Close</Button>}>
        <Alert tone="warning" title="The receipt was not attached">{receiptFailed} You can attach it by editing the expense.</Alert>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={expense ? 'Edit expense' : 'Add an expense'} size="lg">
      <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
        {expense?.pharmacyOrder && (
          <Alert tone="info">
            Added from pharmacy order {expense.pharmacyOrder.referenceCode}
            {expense.pharmacyOrder.pharmacyName ? ` (${expense.pharmacyOrder.pharmacyName})` : ''}. The pharmacy recorded {formatNPR(expense.pharmacyRecordedAmount)} at hand-over; correct the amount if you paid a different sum.
          </Alert>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Category" required placeholder="Choose a category" options={categories.map((c) => ({ value: c.key, label: c.label }))} {...register('category', { required: 'Choose a category' })} error={e.category?.message} />
          <TextField
            label="Amount (Rs)"
            required
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            {...register('amount', {
              required: 'Enter the amount',
              validate: (v) => (Number(v) > 0 ? (Math.abs(Math.round(v * 100) - v * 100) < 1e-6 ? true : 'Use at most 2 decimal places') : 'Enter an amount greater than zero'),
            })}
            error={e.amount?.message}
          />
          <TextField label="Date" required type="date" min="2000-01-01" max={today} {...register('date', { required: 'Enter the date', validate: (v) => v <= today || 'The date cannot be in the future' })} error={e.date?.message} />
          <TextField label="Paid to (optional)" hint="Hospital, clinic, laboratory or pharmacy" maxLength={160} {...register('providerName')} error={e.providerName?.message} />
        </div>
        <TextAreaField label="Description (optional)" rows={2} maxLength={500} {...register('description')} error={e.description?.message} />

        <fieldset className="space-y-3 rounded-md border border-slate-200 p-4">
          <legend className="px-1 text-sm font-semibold text-slate-900">Link to your records (optional)</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Appointment" placeholder={links.loading ? 'Loading…' : 'None'} options={links.appointmentOptions} {...register('appointmentId')} error={e.appointmentId?.message} />
            <SelectField label="Prescription" placeholder={links.loading ? 'Loading…' : 'None'} options={links.prescriptionOptions} {...register('prescriptionId')} error={e.prescriptionId?.message} />
          </div>
          {category === 'medicines' && <MedicinePicker value={medicine} onChange={setMedicine} error={medicineError} />}
        </fieldset>

        <ReceiptControls expense={expense} pendingFile={pendingFile} onPendingFile={setPendingFile} />

        {save.isError && !Object.keys(apiFieldErrors(save.error)).some((p) => FIELDS.includes(p) || p === 'medicineId') && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>{expense ? 'Save changes' : 'Add expense'}</Button>
        </div>
      </form>
    </Modal>
  );
}
