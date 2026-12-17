/**
 * Pharmacy reports. One filter row (the date range) scopes every number on the page.
 * "Revenue" is the amount staff recorded at hand-over — the platform does not process payments.
 */
import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, ClipboardList, PackageCheck, PackageX, Wallet } from 'lucide-react';
import { Card, EmptyState, ErrorState, LoadingBlock, PageHeader, StatCard, TextField } from '../../components/ui/index.js';
import { TimeBarChart } from '../../components/charts/TimeBarChart.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { ORDER_STATUS, reportsApi } from '../../services/pharmacy.js';
import { formatNPR, toDateInputValue } from '../../utils/format.js';
import { DEFAULT_TIMEZONE } from '../../utils/config.js';
import { useOrganization } from './useOrganization.js';

const DAY_MS = 86_400_000;
const PRESETS = [
  { key: '7', label: 'Last 7 days', days: 7 },
  { key: '30', label: 'Last 30 days', days: 30 },
  { key: '90', label: 'Last 90 days', days: 90 },
  { key: '365', label: 'Last 12 months', days: 365 },
];
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('en-GB', { timeZone: DEFAULT_TIMEZONE, day: 'numeric', month: 'short' });
const monthLabel = new Intl.DateTimeFormat('en-GB', { timeZone: DEFAULT_TIMEZONE, month: 'short', year: 'numeric' });

const MAX_DAYS = 366;
const daysBetween = ({ from, to }) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;

function rangeFor(days) {
  const to = toDateInputValue();
  const from = toDateInputValue(new Date(Date.now() - (days - 1) * DAY_MS));
  return { from, to };
}

/**
 * Turns the server's per-day totals into evenly spaced buckets across the whole range (days
 * without dispensing count as zero): daily up to 35 days, weekly up to 20 weeks, else monthly.
 * Weeks run from the first day of the range. A week or month cut short by the range is marked
 * "partial" so a short column is not misread as a slow period.
 */
export function bucketize(report) {
  const byDay = new Map(report.daily.map((d) => [d.date, d]));
  const start = new Date(report.range.from).getTime();
  const end = new Date(report.range.to).getTime();
  const days = [];
  for (let t = start; t < end; t += DAY_MS) {
    const key = ymd.format(new Date(t));
    const d = byDay.get(key);
    days.push({ key, at: new Date(t), orders: d?.orders ?? 0, revenue: d?.revenue ?? 0 });
  }
  const unit = days.length <= 35 ? 'day' : days.length <= 140 ? 'week' : 'month';
  if (unit === 'day') return { unit, buckets: days.map((d) => ({ ...d, label: dayLabel.format(d.at), longLabel: dayLabel.format(d.at) })) };
  const groups = new Map();
  days.forEach((d, i) => {
    const key = unit === 'week' ? `w${Math.floor(i / 7)}` : d.key.slice(0, 7);
    const g = groups.get(key) ?? { key, first: d, last: d, days: 0, orders: 0, revenue: 0 };
    g.last = d;
    g.days += 1;
    g.orders += d.orders;
    g.revenue += d.revenue;
    groups.set(key, g);
  });
  const nextDay = (d) => ymd.format(new Date(d.at.getTime() + DAY_MS));
  return {
    unit,
    buckets: [...groups.values()].map((g) => {
      const span = `${dayLabel.format(g.first.at)} – ${dayLabel.format(g.last.at)}`;
      const partial = unit === 'week' ? g.days < 7 : !g.first.key.endsWith('-01') || nextDay(g.last).slice(0, 7) === g.key;
      return {
        key: g.key,
        orders: g.orders,
        revenue: Math.round(g.revenue * 100) / 100,
        partial,
        label: unit === 'week' ? dayLabel.format(g.first.at) : monthLabel.format(g.first.at),
        longLabel: unit === 'week' ? `Week of ${span}${partial ? ' (partial week)' : ''}` : partial ? `${monthLabel.format(g.first.at)} (${span} only)` : monthLabel.format(g.first.at),
      };
    }),
  };
}

function DispensingChart({ report }) {
  const [measure, setMeasure] = useState('orders');
  const { unit, buckets } = useMemo(() => bucketize(report), [report]);
  const total = report.dispensed.orders;
  const isOrders = measure === 'orders';
  const series = buckets.map((b) => ({ key: b.key, label: b.label, longLabel: b.longLabel, value: isOrders ? b.orders : b.revenue }));
  const per = { day: 'per day', week: 'per week', month: 'per month' }[unit];

  return (
    <Card
      title={isOrders ? `Orders dispensed ${per}` : `Amount recorded ${per}`}
      description="Times are in Nepal time."
      actions={
        <div role="group" aria-label="Measure shown" className="inline-flex rounded-md border border-slate-300 p-0.5 text-sm">
          {[{ key: 'orders', label: 'Orders' }, { key: 'revenue', label: 'Amount' }].map((m) => (
            <button key={m.key} type="button" aria-pressed={measure === m.key} onClick={() => setMeasure(m.key)} className={`rounded px-3 py-1 ${measure === m.key ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>{m.label}</button>
          ))}
        </div>
      }
    >
      {total === 0 ? (
        <EmptyState icon={PackageCheck} title="No orders were dispensed in this period" />
      ) : (
        <>
          <TimeBarChart
            buckets={series}
            title={isOrders ? `Orders dispensed ${per}` : `Amount recorded ${per}, in rupees`}
            valueName={isOrders ? 'orders' : ''}
            integer={isOrders}
            formatValue={isOrders ? (v) => String(v) : (v) => formatNPR(v)}
            formatTick={isOrders ? (v) => String(v) : (v) => (v >= 10_000 ? compact.format(v) : String(v))}
          />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-brand-700">Show as table</summary>
            <div className="mt-2 max-h-72 overflow-y-auto rounded-md border border-slate-200">
              <table className="min-w-full text-sm">
                <caption className="sr-only">Dispensed orders and amounts {per}</caption>
                <thead className="sticky top-0 bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Period</th><th scope="col" className="px-3 py-2 text-right">Orders</th><th scope="col" className="px-3 py-2 text-right">Amount</th></tr></thead>
                <tbody className="divide-y divide-slate-100" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {buckets.map((b) => (
                    <tr key={b.key}><td className="px-3 py-1.5">{b.longLabel}</td><td className="px-3 py-1.5 text-right">{b.orders}</td><td className="px-3 py-1.5 text-right">{formatNPR(b.revenue)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </Card>
  );
}

/** Ranked horizontal bars, one hue, largest first, value at the bar tip. */
function TopProducts({ items }) {
  const max = Math.max(1, ...items.map((t) => t.units));
  return (
    <Card title="Most dispensed products" description="Units handed over in this period.">
      {items.length ? (
        <ol className="space-y-3">
          {items.map((t) => (
            <li key={t.itemId} className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-center sm:gap-3">
              <span className="truncate text-sm text-slate-800" title={t.name}>{t.name}</span>
              <span className="flex items-center gap-2">
                <span className="h-2.5 rounded-r" style={{ width: `${Math.max(2, (t.units / max) * 100)}%`, backgroundColor: '#0d9488', maxWidth: 'calc(100% - 4rem)' }} aria-hidden="true" />
                <span className="text-sm font-medium text-slate-900" style={{ fontVariantNumeric: 'tabular-nums' }}>{t.units}<span className="sr-only"> {t.unit ?? 'units'}</span></span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-slate-600">Nothing dispensed yet.</p>
      )}
    </Card>
  );
}

export default function OrgReportsPage() {
  useDocumentTitle('Reports');
  const { orgId } = useOrganization();
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState(rangeFor(30));
  const range = preset === 'custom' ? custom : rangeFor(PRESETS.find((p) => p.key === preset).days);
  const rangeError = !range.from || !range.to ? 'Choose both dates.' : range.from > range.to ? 'The start date must be on or before the end date.' : daysBetween(range) > MAX_DAYS ? `Choose at most ${MAX_DAYS} days.` : null;
  const query = useQuery({ queryKey: ['org-report', orgId, range.from, range.to], queryFn: () => reportsApi.summary(orgId, range), placeholderData: keepPreviousData, enabled: !rangeError });
  const r = query.data;
  const openOrders = r ? ['requested', 'quoted', 'confirmed', 'preparing', 'ready'].reduce((sum, s) => sum + (r.ordersByStatus[s] ?? 0), 0) : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Orders and stock for your pharmacy. Amounts are what your staff recorded at hand-over; payments are not processed by the platform." />

      <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Date range">
        <div className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5 text-sm">
          {[...PRESETS, { key: 'custom', label: 'Custom' }].map((p) => (
            <button key={p.key} type="button" aria-pressed={preset === p.key} onClick={() => setPreset(p.key)} className={`rounded px-3 py-1.5 ${preset === p.key ? 'bg-brand-700 font-medium text-white' : 'text-slate-700 hover:bg-slate-100'}`}>{p.label}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <>
            <TextField label="From" type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <TextField label="To" type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} error={rangeError ?? undefined} />
          </>
        )}
      </div>

      {query.isPending && !rangeError && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {r && (
        <div className={`space-y-6 transition-opacity ${query.isFetching ? 'opacity-60' : ''}`} aria-busy={query.isFetching || undefined}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Orders dispensed" value={r.dispensed.orders.toLocaleString('en-IN')} icon={PackageCheck} />
            <StatCard label="Amount recorded" value={formatNPR(r.dispensed.revenue)} icon={Wallet} />
            <StatCard label="With a prescription" value={r.dispensed.withPrescription.toLocaleString('en-IN')} hint={r.dispensed.orders ? `${Math.round((r.dispensed.withPrescription / r.dispensed.orders) * 100)}% of dispensed orders` : undefined} icon={ClipboardList} />
            <StatCard label="Open orders" value={openOrders.toLocaleString('en-IN')} hint="Created in this period, not yet completed" icon={CalendarClock} tone="slate" />
          </div>

          <DispensingChart report={r} />

          <div className="grid gap-6 lg:grid-cols-2">
            <TopProducts items={r.topProducts} />
            <Card title="Orders by status" description="Orders created in this period.">
              <dl className="divide-y divide-slate-100 text-sm">
                {Object.entries(ORDER_STATUS).map(([key, s]) => (
                  <div key={key} className="flex justify-between py-1.5"><dt className="text-slate-700">{s.label}</dt><dd className="font-medium" style={{ fontVariantNumeric: 'tabular-nums' }}>{r.ordersByStatus[key] ?? 0}</dd></div>
                ))}
              </dl>
            </Card>
          </div>

          <Card title="Stock alerts right now" description="Current inventory, not limited to the date range.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Low stock" value={r.inventory.low} icon={AlertTriangle} tone={r.inventory.low ? 'amber' : 'slate'} />
              <StatCard label="Out of stock" value={r.inventory.outOfStock} icon={PackageX} tone={r.inventory.outOfStock ? 'red' : 'slate'} />
              <StatCard label="Expiring within 60 days" value={r.inventory.expiringSoon} icon={CalendarClock} tone={r.inventory.expiringSoon ? 'amber' : 'slate'} />
              <StatCard label="Products with expired stock" value={r.inventory.expired} icon={AlertTriangle} tone={r.inventory.expired ? 'red' : 'slate'} />
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
