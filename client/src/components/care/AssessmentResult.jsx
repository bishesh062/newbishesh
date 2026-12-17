import { Link } from 'react-router';
import { AlertTriangle, CheckCircle2, Stethoscope } from 'lucide-react';
import clsx from 'clsx';
import { Alert, Badge } from '../ui/index.js';
import { LEVEL_STYLES } from '../../services/care.js';
import { EmergencyPanel } from './EmergencyPanel.jsx';

export function LevelBadge({ level }) {
  const style = LEVEL_STYLES[level];
  return style ? <Badge tone={style.tone}>{style.label}</Badge> : null;
}

export function RuleSetNotice({ ruleSet }) {
  if (!ruleSet || ruleSet.clinicallyReviewed) return null;
  return (
    <Alert tone="warning" title="Draft guidance — not yet reviewed by a clinician">
      These rules (version {ruleSet.version}) were written from general first-aid and triage guidance and have not yet been reviewed by a licensed clinician. Use them only as a rough guide, and ask a health professional if you are unsure.
    </Alert>
  );
}

/** Renders a symptom-check result from the server. `showDoctorLinks` adds "find a doctor" links. */
export function AssessmentResult({ result, showDoctorLinks = true }) {
  if (result.level === 'emergency') {
    return (
      <div className="space-y-4">
        <EmergencyPanel flags={result.redFlags.length ? result.redFlags : []} />
        {!result.redFlags.length && result.reasons.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {result.reasons.map((r) => (
              <li key={r.ruleId}>{r.text}</li>
            ))}
          </ul>
        )}
        <RuleSetNotice ruleSet={result.ruleSet} />
        <p className="text-xs text-slate-600">{result.disclaimer}</p>
      </div>
    );
  }
  const style = LEVEL_STYLES[result.level];
  return (
    <div className="space-y-5">
      <section aria-labelledby="result-heading" className={clsx('rounded-xl border-2 p-5', style.box)}>
        <p className="text-sm font-semibold uppercase tracking-wide">{style.label}</p>
        <h2 id="result-heading" className="mt-1 text-2xl font-bold">{result.headline}</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          {result.advice.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </section>

      {result.reasons.length > 0 && (
        <section>
          <h3 className="font-semibold">Why we suggest this</h3>
          <ul className="mt-1 space-y-1 text-sm text-slate-700">
            {result.reasons.map((r) => (
              <li key={r.ruleId} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />{r.text}</li>
            ))}
          </ul>
        </section>
      )}

      {result.matchedSymptoms.length > 0 && (
        <p className="text-sm text-slate-700">
          <span className="font-medium">Symptoms considered: </span>
          {result.matchedSymptoms.map((s) => s.label).join(', ')}
          {result.negatedSymptoms?.length > 0 && <span className="text-slate-500"> · You said you do not have: {result.negatedSymptoms.map((s) => s.label.toLowerCase()).join(', ')}</span>}
        </p>
      )}

      {result.negatedDangerSigns?.length > 0 && (
        <p className="text-sm text-slate-700">
          <span className="font-medium">Danger signs you said you do not have: </span>
          {result.negatedDangerSigns.map((f) => `“${f.matched}”`).join(', ')}. If any of them is happening, get emergency help now.
        </p>
      )}

      {result.selfCare.length > 0 && (
        <section>
          <h3 className="font-semibold">Looking after yourself</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {result.selfCare.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}

      {result.watchFor.length > 0 && (
        <section className="rounded-lg border border-red-200 bg-white p-4">
          <h3 className="flex items-center gap-2 font-semibold text-red-800"><AlertTriangle className="h-4 w-4" aria-hidden="true" />Get emergency help if you notice</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {result.watchFor.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <Link to="/emergency" className="mt-2 inline-block text-sm font-medium text-red-700 underline">Emergency help</Link>
        </section>
      )}

      {showDoctorLinks && result.suggestedSpecializations.length > 0 && (
        <section>
          <h3 className="font-semibold">Who can help</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {result.suggestedSpecializations.map((s) => (
              <Link key={s} to={`/doctors?specialization=${encodeURIComponent(s)}`} className="inline-flex items-center gap-1.5 rounded-md border border-brand-200 bg-white px-3 py-1.5 text-sm text-brand-800 hover:bg-brand-50">
                <Stethoscope className="h-4 w-4" aria-hidden="true" />Find {s} doctors
              </Link>
            ))}
          </div>
        </section>
      )}

      <RuleSetNotice ruleSet={result.ruleSet} />
      <p className="text-xs text-slate-600">{result.disclaimer}</p>
    </div>
  );
}
