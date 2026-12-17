/**
 * Simple responsive data table. On small screens it scrolls horizontally rather than
 * squeezing columns until they are unreadable.
 *   columns: [{ key, header, render?: (row) => node, className? }]
 * With onRowClick, a mouse click anywhere on a row opens it, and each row also gets a real "Open"
 * button (named with rowLabel, e.g. "Open order RX-1") so keyboard and screen-reader users can too.
 */
import clsx from 'clsx';

export function DataTable({ columns, rows, rowKey = (r) => r.id, caption, onRowClick, rowLabel, empty }) {
  if (!rows?.length && empty) return empty;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="bg-slate-50">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={clsx('px-4 py-2.5 text-left font-semibold text-slate-700', c.className)}>
                {c.header}
              </th>
            ))}
            {onRowClick && (
              <th scope="col" className="px-4 py-2.5">
                <span className="sr-only">Open</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={rowKey(row)} className={clsx(onRowClick && 'cursor-pointer hover:bg-slate-50')} onClick={onRowClick ? () => onRowClick(row) : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={clsx('px-4 py-3 align-top text-slate-800', c.className)}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
              {onRowClick && (
                <td className="px-4 py-3 text-right align-top">
                  <button
                    type="button"
                    aria-label={rowLabel ? `Open ${rowLabel(row)}` : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRowClick(row);
                    }}
                    className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50"
                  >
                    Open
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
