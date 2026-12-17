/**
 * Accessible form controls: each control is linked to its label, hint and error message
 * (aria-describedby / aria-invalid), so screen readers announce problems correctly.
 * They accept `ref` directly (React 19), which makes them work with react-hook-form's register().
 */
import { useId } from 'react';
import clsx from 'clsx';

const controlBase =
  'block w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 disabled:bg-slate-100 disabled:text-slate-500';

function useFieldIds(id) {
  const generated = useId();
  const controlId = id ?? generated;
  return { controlId, hintId: `${controlId}-hint`, errorId: `${controlId}-error` };
}

function FieldShell({ label, required, hint, error, controlId, hintId, errorId, className, children }) {
  return (
    <div className={clsx('space-y-1', className)}>
      {label && (
        <label htmlFor={controlId} className="block text-sm font-medium text-slate-800">
          {label}
          {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {hint && !error && <p id={hintId} className="text-xs text-slate-500">{hint}</p>}
      {error && <p id={errorId} className="text-xs font-medium text-red-700" role="alert">{error}</p>}
    </div>
  );
}

function describedBy({ hint, error, hintId, errorId }) {
  return [hint && !error ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
}

export function TextField({ label, hint, error, required, className, id, ref, ...props }) {
  const ids = useFieldIds(id);
  return (
    <FieldShell {...{ label, hint, error, required, className, ...ids }}>
      <input
        ref={ref}
        id={ids.controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy({ hint, error, ...ids })}
        aria-required={required || undefined}
        className={clsx(controlBase, error ? 'border-red-500' : 'border-slate-300')}
        {...props}
      />
    </FieldShell>
  );
}

export function TextAreaField({ label, hint, error, required, className, id, rows = 3, ref, ...props }) {
  const ids = useFieldIds(id);
  return (
    <FieldShell {...{ label, hint, error, required, className, ...ids }}>
      <textarea
        ref={ref}
        id={ids.controlId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy({ hint, error, ...ids })}
        className={clsx(controlBase, error ? 'border-red-500' : 'border-slate-300')}
        {...props}
      />
    </FieldShell>
  );
}

export function SelectField({ label, hint, error, required, className, id, options = [], placeholder, ref, ...props }) {
  const ids = useFieldIds(id);
  return (
    <FieldShell {...{ label, hint, error, required, className, ...ids }}>
      <select
        ref={ref}
        id={ids.controlId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy({ hint, error, ...ids })}
        className={clsx(controlBase, error ? 'border-red-500' : 'border-slate-300')}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => {
          const opt = typeof o === 'string' ? { value: o, label: o } : o;
          return (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          );
        })}
      </select>
    </FieldShell>
  );
}

export function CheckboxField({ label, hint, error, className, id, ref, ...props }) {
  const ids = useFieldIds(id);
  return (
    <div className={clsx('space-y-1', className)}>
      <div className="flex items-start gap-2">
        <input
          ref={ref}
          id={ids.controlId}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy({ hint, error, ...ids })}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
          {...props}
        />
        <label htmlFor={ids.controlId} className="text-sm text-slate-800">{label}</label>
      </div>
      {hint && !error && <p id={ids.hintId} className="pl-6 text-xs text-slate-500">{hint}</p>}
      {error && <p id={ids.errorId} className="pl-6 text-xs font-medium text-red-700" role="alert">{error}</p>}
    </div>
  );
}
