import { Upload } from 'lucide-react';

/** A keyboard-accessible file picker styled as a button. */
export function FileInputButton({ label, accept, onFile, loading, icon: Icon = Upload, disabled }) {
  return (
    <label className="inline-flex">
      <input
        type="file"
        accept={accept}
        disabled={disabled || loading}
        className="peer sr-only"
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          ev.target.value = '';
          if (f) onFile(f);
        }}
      />
      <span className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 peer-focus-visible:outline-2 peer-focus-visible:outline-brand-600 peer-disabled:cursor-not-allowed peer-disabled:opacity-60">
        <Icon className="h-4 w-4" aria-hidden="true" />
        {loading ? 'Uploading…' : label}
      </span>
    </label>
  );
}
