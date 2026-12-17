/** Set monthly or yearly spending limits, for all healthcare spending or one category. */
import { useFieldArray } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Modal, SelectField, TextField } from '../../components/ui/index.js';
import { useServerForm } from '../../hooks/useServerForm.js';
import { apiErrorMessage, apiFieldErrors } from '../../services/api.js';
import { expensesApi } from '../../services/expenses.js';
import { errorAt } from '../../utils/validation.js';

const MAX_BUDGETS = 20;
const PERIODS = [
  { value: 'monthly', label: 'Each month' },
  { value: 'yearly', label: 'Each year' },
];

export function BudgetsDialog({ budgets, categories, onClose }) {
  const queryClient = useQueryClient();
  const { register, handleSubmit, control, setError, formState } = useServerForm({
    defaultValues: { budgets: budgets.map((b) => ({ category: b.category ?? '', period: b.period, limit: b.limit })) },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'budgets' });
  const save = useMutation({
    mutationFn: (list) => expensesApi.saveBudgets(list),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      onClose();
    },
    onError: (err) => {
      for (const [path, message] of Object.entries(apiFieldErrors(err))) {
        if (/^budgets\.\d+\.(category|period|limit)$/.test(path)) setError(path, { type: 'server', message });
      }
    },
  });
  const e = formState.errors;
  const categoryOptions = [{ value: '', label: 'All healthcare spending' }, ...categories.map((c) => ({ value: c.key, label: c.label }))];

  const submit = (v) => {
    const seen = new Set();
    let duplicate = false;
    v.budgets.forEach((b, i) => {
      const key = `${b.category}:${b.period}`;
      if (seen.has(key)) {
        setError(`budgets.${i}.category`, { type: 'duplicate', message: 'There is already a budget for this category and period' });
        duplicate = true;
      }
      seen.add(key);
    });
    if (duplicate) return;
    save.mutate(v.budgets.map((b) => ({ category: b.category || null, period: b.period, limit: Number(b.limit) })));
  };

  return (
    <Modal open onClose={onClose} title="Budgets" description="You get a notice in the app when spending goes over a limit. Nothing is blocked." size="lg">
      <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
        {fields.length === 0 && <p className="text-sm text-slate-600">No budgets. Add one below, or save to remove them all.</p>}
        {fields.map((f, i) => (
          <div key={f.id} className="grid items-start gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-[1fr_10rem_10rem_auto]">
            <SelectField label="Spending on" options={categoryOptions} {...register(`budgets.${i}.category`)} error={errorAt(e, `budgets.${i}.category`)} />
            <SelectField label="Period" options={PERIODS} {...register(`budgets.${i}.period`)} error={errorAt(e, `budgets.${i}.period`)} />
            <TextField
              label="Limit (Rs)"
              type="number"
              inputMode="decimal"
              min="1"
              step="0.01"
              {...register(`budgets.${i}.limit`, { required: 'Enter a limit', validate: (v) => Number(v) >= 1 || 'Set a limit of at least Rs 1' })}
              error={errorAt(e, `budgets.${i}.limit`)}
            />
            <Button variant="ghost" size="sm" icon={Trash2} className="sm:mt-6" onClick={() => remove(i)} aria-label={`Remove budget ${i + 1}`}>
              <span className="sm:sr-only">Remove</span>
            </Button>
          </div>
        ))}
        {fields.length < MAX_BUDGETS && (
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => append({ category: '', period: 'monthly', limit: '' })}>Add a budget</Button>
        )}
        {save.isError && Object.keys(apiFieldErrors(save.error)).length === 0 && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save budgets</Button>
        </div>
      </form>
    </Modal>
  );
}
