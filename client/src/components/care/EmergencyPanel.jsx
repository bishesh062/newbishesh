import { Siren } from 'lucide-react';
import { Button } from '../ui/index.js';

/**
 * Shown the moment a danger sign is reported. Rendered from bundled data, so it never waits on
 * the network.
 */
export function EmergencyPanel({ flags = [], onBack }) {
  const firstAid = [...new Set(flags.map((f) => f.advice).filter(Boolean))];
  return (
    <section role="alert" aria-labelledby="emergency-heading" className="rounded-xl border-2 border-red-500 bg-red-50 p-5 text-red-950 sm:p-6">
      <div className="flex items-start gap-3">
        <Siren className="mt-1 h-8 w-8 shrink-0 text-red-600" aria-hidden="true" />
        <div>
          <h2 id="emergency-heading" className="text-2xl font-bold">Get emergency help now</h2>
          <p className="mt-1 text-base">Contact emergency services or go to the nearest hospital emergency department immediately. Do not wait for an online appointment.</p>
        </div>
      </div>
      {flags.length > 0 && (
        <div className="mt-4">
          <h3 className="font-semibold">You reported</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {flags.map((f) => (
              <li key={f.id}>{f.matched ? `"${f.matched}" — ${f.question}` : f.question}</li>
            ))}
          </ul>
        </div>
      )}
      {firstAid.length > 0 && (
        <div className="mt-4">
          <h3 className="font-semibold">While you get help</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {firstAid.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button to="/emergency" variant="danger" size="lg" icon={Siren}>Emergency contacts & nearest hospitals</Button>
        {onBack && <Button variant="secondary" onClick={onBack}>I answered by mistake — go back</Button>}
      </div>
      <p className="mt-4 text-xs text-red-900/80">If you are unsure, treat it as an emergency. This tool does not diagnose conditions.</p>
    </section>
  );
}
