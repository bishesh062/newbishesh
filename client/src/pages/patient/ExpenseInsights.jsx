/**
 * The expense dashboard's charts and summaries: spending per month for a year, where the money
 * went by category, totals per year, and budgets. One hue for magnitude (#0d9488, validated);
 * budget status always comes with an icon and a label, never colour alone.
 */
import { AlertTriangle, CheckCircle2, CircleAlert, PiggyBank, ReceiptText } from 'lucide-react';
import { Button, Card, EmptyState } from '../../components/ui/index.js';
import { TimeBarChart } from '../../components/charts/TimeBarChart.jsx';
import { BUDGET_STATUS } from '../../services/expenses.js';
import { formatNPR } from '../../utils/format.js';

const BAR = '#0d9488';
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const monthShort = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const monthLong = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const tabular = { fontVariantNumeric: 'tabular-nums' };

/**
 * Months of the report's year that have started (Nepal calendar): a month still to come is not
 * shown as a month with no spending. The current month is labelled "so far".
 */
export function monthBuckets(report) {
  const [thisYear, thisMonth] = report.today.split('-').map(Number);
  const shown = report.year < thisYear ? 12 : report.year === thisYear ? thisMonth : 0;
  return report.monthly.slice(0, shown).map((m, i) => {
    const at = new Date(`${m.month}-01T00:00:00Z`);
    const current = report.year === thisYear && i + 1 === thisMonth;
    return { key: m.month, label: monthShort.format(at), longLabel: `${monthLong.format(at)}${current ? ' (so far)' : ''}`, value: m.total, count: m.count };
  });
}

export function MonthlySpending({ report }) {
  const buckets = monthBuckets(report);
  const hasSpending = buckets.some((b) => b.value > 0);
  return (
    <Card title={`Spending per month in ${report.year}`} description="Dates are in Nepal time.">
      {!hasSpending ? (
        <EmptyState icon={ReceiptText} title={`No expenses recorded for ${report.year}`} />
      ) : (
        <>
          <TimeBarChart
            buckets={buckets}
            title={`Healthcare spending per month in ${report.year}, in rupees`}
            formatValue={(v) => formatNPR(v)}
            formatTick={(v) => (v >= 10_000 ? compact.format(v) : String(v))}
          />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-brand-700">Show as table</summary>
            <table className="mt-2 min-w-full text-sm">
              <caption className="sr-only">Spending per month in {report.year}</caption>
              <thead className="bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Month</th><th scope="col" className="px-3 py-2 text-right">Expenses</th><th scope="col" className="px-3 py-2 text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-slate-100" style={tabular}>
                {buckets.map((b) => (
                  <tr key={b.key}><td className="px-3 py-1.5">{b.longLabel}</td><td className="px-3 py-1.5 text-right">{b.count}</td><td className="px-3 py-1.5 text-right">{formatNPR(b.value)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Card>
  );
}

/** Ranked bars, largest first; one hue; amount and share at the bar end. */
export function CategoryBreakdown({ report }) {
  const rows = report.byCategory.filter((c) => c.total > 0);
  const max = Math.max(0, ...rows.map((c) => c.total));
  const yearTotal = report.totals.year;
  const headline = [
    { key: 'medicines', label: 'Medicines' },
    { key: 'consultations', label: 'Doctor consultations' },
    { key: 'hospital', label: 'Hospital care', hint: 'Visits, admission and emergency care' },
  ];
  return (
    <Card title={`Where the money went in ${report.year}`} description="Share of the year's recorded spending.">
      <dl className="mb-5 grid gap-3 sm:grid-cols-3">
        {headline.map((h) => (
          <div key={h.key} className="rounded-md bg-slate-50 px-3 py-2">
            <dt className="text-xs text-slate-600" title={h.hint}>{h.label}</dt>
            <dd className="text-lg font-semibold text-slate-900" style={tabular}>{formatNPR(report.groups[h.key])}</dd>
          </div>
        ))}
      </dl>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-600">Nothing recorded for {report.year} yet.</p>
      ) : (
        <ol className="space-y-3">
          {rows.map((c) => (
            <li key={c.category} className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,12rem)_1fr] sm:items-center sm:gap-3">
              <span className="text-sm text-slate-800">{c.label}</span>
              <span className="flex items-center gap-2">
                <span className="h-2.5 rounded-r" style={{ width: `${Math.max(2, (c.total / max) * 100)}%`, backgroundColor: BAR, maxWidth: 'calc(100% - 9rem)' }} aria-hidden="true" />
                <span className="whitespace-nowrap text-sm text-slate-900" style={tabular}>
                  <span className="font-medium">{formatNPR(c.total)}</span> <span className="text-slate-500">· {percent(c.total, yearTotal)}%</span>
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function YearlyTotals({ years, selectedYear, onSelect }) {
  if (years.length < 2) return null;
  return (
    <Card title="Totals per year">
      <table className="min-w-full text-sm">
        <caption className="sr-only">Healthcare spending per year</caption>
        <thead className="bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Year</th><th scope="col" className="px-3 py-2 text-right">Expenses</th><th scope="col" className="px-3 py-2 text-right">Amount</th></tr></thead>
        <tbody className="divide-y divide-slate-100" style={tabular}>
          {years.map((y) => (
            <tr key={y.year} className={y.year === selectedYear ? 'bg-brand-50' : undefined}>
              <td className="px-3 py-1.5">
                <button type="button" className="text-brand-700 underline-offset-2 hover:underline" onClick={() => onSelect(y.year)} aria-current={y.year === selectedYear ? 'true' : undefined}>{y.year}</button>
              </td>
              <td className="px-3 py-1.5 text-right">{y.count}</td>
              <td className="px-3 py-1.5 text-right">{formatNPR(y.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const STATUS_ICON = { ok: CheckCircle2, near: AlertTriangle, over: CircleAlert };
const STATUS_TEXT = { ok: 'text-green-800', near: 'text-amber-800', over: 'text-red-700' };
const STATUS_FILL = { ok: '#0d9488', near: '#d97706', over: '#dc2626' };

export function Budgets({ budgets, onEdit, canEdit }) {
  return (
    <Card
      title="Budgets"
      description="Spending limits you set for yourself. Periods follow the Nepal calendar."
      actions={canEdit && <Button size="sm" variant="secondary" onClick={onEdit}>{budgets.length ? 'Edit budgets' : 'Set a budget'}</Button>}
    >
      {budgets.length === 0 ? (
        <EmptyState icon={PiggyBank} title="No budgets yet" description="Set a monthly or yearly limit, for all healthcare spending or one category. You get a notice here when you go over it." />
      ) : (
        <ul className="space-y-4">
          {budgets.map((b) => {
            const Icon = STATUS_ICON[b.status];
            return (
              <li key={b.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">{b.categoryLabel} <span className="font-normal text-slate-500">· {b.period === 'monthly' ? b.periodLabel : `Year ${b.periodLabel}`}</span></p>
                  <p className={`inline-flex items-center gap-1 text-sm font-medium ${STATUS_TEXT[b.status]}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {BUDGET_STATUS[b.status].label}
                  </p>
                </div>
                <div
                  className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"
                  role="meter"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, b.percent)}
                  aria-valuetext={`${b.percent}% of the limit used`}
                  aria-label={`${b.categoryLabel}, ${b.periodLabel}`}
                >
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, b.percent)}%`, backgroundColor: STATUS_FILL[b.status] }} />
                </div>
                <p className="mt-1 text-xs text-slate-600" style={tabular}>
                  {formatNPR(b.spent)} of {formatNPR(b.limit)} ({b.percent}%)
                  {b.status === 'over' ? ` · ${formatNPR(b.spent - b.limit)} over` : ` · ${formatNPR(b.remaining)} left`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
