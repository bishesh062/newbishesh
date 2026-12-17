/**
 * Healthcare expenses: what the patient has spent, by month, year and category, budgets, and
 * the list of entries with filters and CSV/PDF export. Amounts are what the patient recorded
 * (or what a pharmacy recorded at hand-over); the platform processes no payments.
 */
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Download, FileText, Landmark, Paperclip, Pencil, Plus, ReceiptText, Trash2, Wallet } from 'lucide-react';
import { Alert, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, StatCard, TextField } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { expensesApi } from '../../services/expenses.js';
import { openPrivateFile } from '../../services/organizations.js';
import { formatDate, formatNPR, toDateInputValue } from '../../utils/format.js';

/** A calendar date (YYYY-MM-DD) shown as written, whatever the display time zone. */
const formatDay = (ymd) => formatDate(`${ymd}T00:00:00Z`, { timeZone: 'UTC' });
import { Budgets, CategoryBreakdown, MonthlySpending, YearlyTotals } from './ExpenseInsights.jsx';
import { ExpenseDialog } from './ExpenseDialog.jsx';
import { BudgetsDialog } from './BudgetsDialog.jsx';

const EMPTY_FILTERS = { from: '', to: '', category: '', q: '' };

function Overview({ report }) {
  const t = report.totals;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard icon={CalendarDays} label={`This month (${t.thisMonthLabel})`} value={formatNPR(t.thisMonth)} />
      <StatCard icon={Wallet} label={`In ${report.year}`} value={formatNPR(t.year)} hint={`${t.yearCount} ${t.yearCount === 1 ? 'expense' : 'expenses'}`} />
      <StatCard icon={Landmark} label={`Monthly average, ${report.year}`} value={t.monthlyAverage == null ? '—' : formatNPR(t.monthlyAverage)} hint="Over the months of the year so far" />
      <StatCard icon={ReceiptText} label="Total recorded" value={formatNPR(t.allTime)} hint={`${t.allTimeCount} ${t.allTimeCount === 1 ? 'expense' : 'expenses'} in all`} />
    </div>
  );
}

function linkedText(e) {
  return [
    e.appointment && `Appointment ${e.appointment.referenceCode}`,
    e.prescription && `Prescription ${e.prescription.referenceCode}`,
    e.pharmacyOrder && `Order ${e.pharmacyOrder.referenceCode}`,
    e.medicine && e.medicine.name,
  ].filter(Boolean);
}

function ExpenseList({ categories, canEdit, onEdit, onDelete }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const q = useDebounce(filters.q.trim());
  const rangeError = filters.from && filters.to && filters.from > filters.to ? 'The start date must be on or before the end date.' : null;
  const params = { from: filters.from, to: filters.to, category: filters.category, q, page };
  const query = useQuery({ queryKey: ['expenses', 'list', params], queryFn: () => expensesApi.list(params), placeholderData: keepPreviousData, enabled: !rangeError });
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);
  const set = (key) => (ev) => {
    setFilters((f) => ({ ...f, [key]: ev.target.value }));
    setPage(1);
  };
  const filtered = Boolean(filters.from || filters.to || filters.category || q);

  const download = async (format) => {
    setExporting(format);
    setExportError(null);
    try {
      await openPrivateFile(expensesApi.exportPath(format, { from: filters.from, to: filters.to, category: filters.category }), `healthcare-expenses-${toDateInputValue()}.${format}`);
    } catch (err) {
      setExportError(apiErrorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  const columns = [
    { key: 'date', header: 'Date', render: (e) => <span className="whitespace-nowrap">{formatDay(e.date)}</span> },
    {
      key: 'what',
      header: 'Expense',
      render: (e) => (
        <div className="min-w-48 max-w-md">
          <p className="font-medium text-slate-900">{e.categoryLabel}</p>
          {(e.description || e.providerName) && <p className="text-xs text-slate-600">{[e.providerName, e.description].filter(Boolean).join(' — ')}</p>}
          {linkedText(e).length > 0 && <p className="mt-0.5 text-xs text-slate-500">Linked: {linkedText(e).join(', ')}</p>}
        </div>
      ),
    },
    {
      key: 'amount',
      header: <span className="block text-right">Amount</span>,
      render: (e) => (
        <div className="text-right" style={{ fontVariantNumeric: 'tabular-nums' }}>
          <p className="whitespace-nowrap font-medium text-slate-900">{formatNPR(e.amount)}</p>
          {e.source === 'pharmacy_order' && <p className="whitespace-nowrap text-xs text-slate-500">from pharmacy record</p>}
        </div>
      ),
    },
    {
      key: 'receipt',
      header: 'Receipt',
      render: (e) =>
        e.receipt ? (
          <button type="button" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline" onClick={() => openPrivateFile(e.receipt.url)} aria-label={`View receipt for ${e.categoryLabel} on ${formatDay(e.date)}`}>
            <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />View
          </button>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    ...(canEdit
      ? [{
          key: 'actions',
          header: <span className="sr-only">Actions</span>,
          render: (e) => (
            <div className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" icon={Pencil} onClick={() => onEdit(e)} aria-label={`Edit ${e.categoryLabel} on ${formatDay(e.date)}`} />
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => onDelete(e)} aria-label={`Delete ${e.categoryLabel} on ${formatDay(e.date)}`} />
            </div>
          ),
        }]
      : []),
  ];

  return (
    <Card
      title="All expenses"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={Download} loading={exporting === 'csv'} onClick={() => download('csv')}>CSV</Button>
          <Button size="sm" variant="secondary" icon={FileText} loading={exporting === 'pdf'} onClick={() => download('pdf')}>PDF</Button>
        </div>
      }
    >
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField label="From" type="date" value={filters.from} max={filters.to || undefined} onChange={set('from')} className="w-40" />
        <TextField label="To" type="date" value={filters.to} min={filters.from || undefined} onChange={set('to')} className="w-40" />
        <SelectField label="Category" placeholder="All categories" options={categories.map((c) => ({ value: c.key, label: c.label }))} value={filters.category} onChange={set('category')} className="w-56" />
        <TextField label="Search" placeholder="Description or where paid" value={filters.q} onChange={set('q')} className="w-56" />
        {filtered && <Button size="sm" variant="ghost" onClick={() => { setFilters(EMPTY_FILTERS); setPage(1); }}>Clear filters</Button>}
      </div>
      <p className="mb-3 text-xs text-slate-500">Downloads include every expense matching the dates and category above.</p>
      {rangeError && <Alert tone="warning" className="mb-3">{rangeError}</Alert>}
      {exportError && <Alert tone="error" className="mb-3">{exportError}</Alert>}
      {!rangeError && query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {!rangeError && query.data && (
        <div className={query.isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {query.data.items.length > 0 && (
            <p className="mb-2 text-sm text-slate-700" aria-live="polite">
              {query.data.meta.total} {query.data.meta.total === 1 ? 'expense' : 'expenses'}{filtered ? ' match' : ''} · total <span className="font-semibold">{formatNPR(query.data.meta.totalAmount)}</span>
            </p>
          )}
          <DataTable
            caption="Expenses"
            columns={columns}
            rows={query.data.items}
            empty={<EmptyState icon={ReceiptText} title={filtered ? 'No expenses match these filters' : 'No expenses recorded yet'} description={filtered ? undefined : 'Add what you spend on medicines, consultations, tests and hospital care to see where your money goes.'} />}
          />
          <Pagination meta={query.data.meta} onPageChange={setPage} />
        </div>
      )}
    </Card>
  );
}

export default function PatientExpensesPage() {
  useDocumentTitle('Expenses');
  const { user } = useAuth();
  const meta = useMeta();
  const queryClient = useQueryClient();
  const [year, setYear] = useState(null); // null = this year
  const report = useQuery({ queryKey: ['expenses', 'report', year], queryFn: () => expensesApi.report(year ? { year } : {}), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState(null); // expense | 'new' | null
  const [editingBudgets, setEditingBudgets] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const remove = useMutation({
    mutationFn: (e) => expensesApi.remove(e.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      setDeleting(null);
    },
  });

  const categories = meta.data?.expenseCategories ?? [];
  const canEdit = Boolean(user?.emailVerified);
  const data = report.data;
  const thisYear = data ? Number(data.today.slice(0, 4)) : null;
  const yearOptions = data ? [...new Set([thisYear, ...data.years.map((y) => y.year), data.year])].sort((a, b) => b - a) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Healthcare expenses"
        description="Keep track of what you spend on healthcare. These are amounts you recorded, or that a pharmacy recorded when it handed over your order. They are not bills, and the platform does not take payments."
        actions={canEdit && <Button icon={Plus} onClick={() => setEditing('new')} disabled={!categories.length}>Add expense</Button>}
      />
      {!canEdit && <Alert tone="warning">Verify your email address to add, change or delete expenses.</Alert>}

      {report.isPending && <LoadingBlock />}
      {report.isError && <ErrorState error={report.error} onRetry={report.refetch} />}
      {data && (
        <div className={report.isFetching ? 'space-y-6 opacity-60 transition-opacity' : 'space-y-6 transition-opacity'}>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField label="Year shown in the charts" options={yearOptions.map((y) => ({ value: String(y), label: String(y) }))} value={String(data.year)} onChange={(ev) => setYear(Number(ev.target.value) === thisYear ? null : Number(ev.target.value))} className="w-48" />
          </div>
          <Overview report={data} />
          <div className="grid gap-6 lg:grid-cols-2">
            <MonthlySpending report={data} />
            <CategoryBreakdown report={data} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Budgets budgets={data.budgets} canEdit={canEdit} onEdit={() => setEditingBudgets(true)} />
            <YearlyTotals years={data.years} selectedYear={data.year} onSelect={(y) => setYear(y === thisYear ? null : y)} />
          </div>
        </div>
      )}

      <ExpenseList categories={categories} canEdit={canEdit} onEdit={setEditing} onDelete={setDeleting} />

      {editing && <ExpenseDialog expense={editing === 'new' ? null : editing} categories={categories} onClose={() => setEditing(null)} />}
      {editingBudgets && data && <BudgetsDialog budgets={data.budgets} categories={categories} onClose={() => setEditingBudgets(false)} />}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => { setDeleting(null); remove.reset(); }}
        onConfirm={() => remove.mutate(deleting)}
        loading={remove.isPending}
        title="Delete this expense?"
        message={deleting ? `${deleting.categoryLabel}, ${formatNPR(deleting.amount)} on ${formatDay(deleting.date)}. Its receipt is deleted too. This cannot be undone.` : ''}
        confirmLabel="Delete"
      >
        {remove.isError && <Alert tone="error" className="mt-3">{apiErrorMessage(remove.error)}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
