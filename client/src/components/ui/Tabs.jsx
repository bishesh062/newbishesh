import clsx from 'clsx';

/**
 * A row of mutually exclusive view or filter buttons styled as tabs: tabs = [{ key, label, count? }].
 * Marked up as a labelled group of toggle buttons (aria-pressed) rather than ARIA tabs: each choice
 * changes the content below instead of switching tab panels, every button is reachable with Tab,
 * and Enter or Space selects it.
 */
export function Tabs({ tabs, value, onChange, label = 'Sections' }) {
  return (
    <div role="group" aria-label={label} className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-pressed={value === t.key}
          onClick={() => onChange(t.key)}
          className={clsx(
            '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
            value === t.key ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-600 hover:text-slate-900',
          )}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-700">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
