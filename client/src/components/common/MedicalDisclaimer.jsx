import { Info } from 'lucide-react';

export function MedicalDisclaimer({ children }) {
  return (
    <p className="flex gap-2 rounded-md bg-slate-100 p-3 text-xs leading-relaxed text-slate-700">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        {children ??
          'This platform provides general information and preliminary guidance only. It does not diagnose conditions or replace a qualified healthcare professional. In an emergency, call emergency services immediately.'}
      </span>
    </p>
  );
}
