/**
 * Public symptom checker (no login needed).
 *   1. Danger signs first — answered from bundled data, so emergency guidance appears instantly.
 *   2. About the person, 3. symptoms (pick from a list or describe them), 4. duration/severity.
 *   5. Urgency guidance from the server's rule engine. Never a diagnosis.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { Alert, Button, Card, CheckboxField, ErrorState, LoadingBlock, Modal, SelectField, TextAreaField, TextField } from '../../components/ui/index.js';
import { MedicalDisclaimer } from '../../components/common/MedicalDisclaimer.jsx';
import { EmergencyPanel } from '../../components/care/EmergencyPanel.jsx';
import { AssessmentResult } from '../../components/care/AssessmentResult.jsx';
import { RED_FLAGS } from '../../data/redFlags.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { symptomsApi } from '../../services/care.js';

const STEPS = ['danger', 'about', 'symptoms', 'details'];
const STEP_LABELS = { danger: 'Danger signs', about: 'About the person', symptoms: 'Symptoms', details: 'Details' };
const DURATIONS = [
  { value: '0', label: 'Less than a day' },
  { value: '1', label: '1–2 days' },
  { value: '3', label: '3–6 days' },
  { value: '7', label: '1–2 weeks' },
  { value: '14', label: '2–4 weeks' },
  { value: '30', label: 'More than a month' },
];
const SEVERITIES = [
  { value: 'mild', label: 'Mild', hint: 'Noticeable, but daily activities are fine' },
  { value: 'moderate', label: 'Moderate', hint: 'Gets in the way of daily activities' },
  { value: 'severe', label: 'Severe', hint: 'Hard to do anything; the worst it has been' },
];

export default function SymptomCheckerPage() {
  useDocumentTitle('Symptom checker');
  const { hasRole } = useAuth();
  const isPatient = hasRole('patient');
  const [step, setStep] = useState('danger');
  const [flags, setFlags] = useState([]);
  const [about, setAbout] = useState({ subject: 'self', ageYears: '', ageMonths: '', sex: '', pregnant: false });
  const [selected, setSelected] = useState([]);
  const [details, setDetails] = useState({ durationDays: '', severity: '', save: true });
  const [error, setError] = useState('');
  const [emergencyFlags, setEmergencyFlags] = useState(null);
  const catalog = useQuery({ queryKey: ['symptom-catalog'], queryFn: symptomsApi.catalog, staleTime: 10 * 60_000 });
  const assess = useMutation({ mutationFn: symptomsApi.assess });

  const restart = () => {
    setStep('danger');
    setFlags([]);
    setSelected([]);
    setDetails({ durationDays: '', severity: '', save: true });
    setEmergencyFlags(null);
    assess.reset();
  };

  if (emergencyFlags) {
    return (
      <Shell>
        <EmergencyPanel flags={emergencyFlags} onBack={() => setEmergencyFlags(null)} />
      </Shell>
    );
  }

  if (assess.data) {
    return (
      <Shell>
        <AssessmentResult result={assess.data} />
        <div className="mt-6 flex flex-wrap gap-3">
          <Button variant="secondary" icon={RotateCcw} onClick={restart}>Start a new check</Button>
          {assess.data.assessmentId && <Button to="/patient/assessments" variant="ghost">Saved to your history</Button>}
          {/* The server answers even when the session has lapsed, but then nothing is saved. */}
          {assess.variables?.save && !assess.data.assessmentId && <p className="text-sm text-slate-600">This check was not saved to your history because your session has ended. Sign in again to save future checks.</p>}
          {!isPatient && <p className="text-sm text-slate-600"><Link to="/register" className="text-brand-700 underline">Create a free account</Link> to save checks and book doctors.</p>}
        </div>
      </Shell>
    );
  }

  const stepIndex = STEPS.indexOf(step);
  const goNext = () => {
    setError('');
    setStep(STEPS[stepIndex + 1]);
  };
  const goBack = () => setStep(STEPS[stepIndex - 1]);

  const submit = () => {
    if (!details.durationDays) return setError('Tell us how long you have had these symptoms.');
    if (!details.severity) return setError('Tell us how bad the symptoms are.');
    setError('');
    const ageYears = Number(about.ageYears);
    assess.mutate({
      symptoms: selected,
      redFlags: [],
      ageYears,
      ...(ageYears < 2 && about.ageMonths !== '' ? { ageMonths: Number(about.ageMonths) } : {}),
      ...(about.sex && about.sex !== 'prefer_not_to_say' ? { sex: about.sex } : {}),
      ...(about.pregnant ? { pregnant: true } : {}),
      durationDays: Number(details.durationDays),
      severity: details.severity,
      subject: about.subject,
      save: isPatient && details.save,
    });
  };

  return (
    <Shell>
      <ol className="mb-6 flex flex-wrap gap-2 text-xs" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={s === step ? 'step' : undefined} className={clsx('rounded-full px-3 py-1', i < stepIndex ? 'bg-brand-100 text-brand-800' : s === step ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-600')}>
            {i + 1}. {STEP_LABELS[s]}
          </li>
        ))}
      </ol>

      {step === 'danger' && <DangerStep flags={flags} setFlags={setFlags} onEmergency={() => setEmergencyFlags(RED_FLAGS.filter((f) => flags.includes(f.id)))} onContinue={goNext} />}

      {step === 'about' && (
        <AboutStep
          about={about}
          setAbout={setAbout}
          error={error}
          onBack={goBack}
          onContinue={() => {
            const age = Number(about.ageYears);
            if (about.ageYears === '' || !Number.isInteger(age) || age < 0 || age > 120) return setError('Enter an age in whole years (0–120).');
            if (age < 2 && about.ageMonths === '') return setError('For children under 2, also enter the months.');
            goNext();
          }}
        />
      )}

      {step === 'symptoms' &&
        (catalog.isPending ? (
          <LoadingBlock />
        ) : catalog.isError ? (
          <ErrorState error={catalog.error} onRetry={catalog.refetch} />
        ) : (
          <SymptomsStep
            symptoms={catalog.data.symptoms}
            selected={selected}
            setSelected={setSelected}
            error={error}
            onEmergency={setEmergencyFlags}
            onBack={goBack}
            onContinue={() => (selected.length ? goNext() : setError('Choose at least one symptom.'))}
          />
        ))}

      {step === 'details' && (
        <Card title="A little more detail">
          <div className="space-y-5">
            <SelectField label="How long have you had these symptoms?" options={DURATIONS} placeholder="Choose…" value={details.durationDays} onChange={(e) => setDetails({ ...details, durationDays: e.target.value })} />
            <fieldset>
              <legend className="mb-2 text-sm font-medium">How bad are they?</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {SEVERITIES.map((s) => (
                  <label key={s.value} className={clsx('cursor-pointer rounded-lg border p-3 text-sm', details.severity === s.value ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-300 hover:bg-slate-50')}>
                    <input type="radio" name="severity" value={s.value} checked={details.severity === s.value} onChange={() => setDetails({ ...details, severity: s.value })} className="sr-only" />
                    <span className="font-medium">{s.label}</span>
                    <span className="mt-0.5 block text-slate-600">{s.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {isPatient && <CheckboxField label="Save this check to my health history" checked={details.save} onChange={(e) => setDetails({ ...details, save: e.target.checked })} />}
            {error && <Alert tone="error">{error}</Alert>}
            {assess.isError && <Alert tone="error">{apiErrorMessage(assess.error)}</Alert>}
            <div className="flex justify-between">
              <Button variant="ghost" icon={ArrowLeft} onClick={goBack}>Back</Button>
              <Button onClick={submit} loading={assess.isPending}>See guidance</Button>
            </div>
          </div>
        </Card>
      )}
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="container-page max-w-3xl py-8">
      <h1 className="text-3xl font-bold tracking-tight">Symptom checker</h1>
      <p className="mt-1 text-slate-600">Find out how urgently to seek care. This is guidance, not a diagnosis.</p>
      <div className="mt-6">{children}</div>
      <div className="mt-8"><MedicalDisclaimer /></div>
    </div>
  );
}

function DangerStep({ flags, setFlags, onEmergency, onContinue }) {
  const toggle = (id) => setFlags(flags.includes(id) ? flags.filter((f) => f !== id) : [...flags, id]);
  return (
    <Card title="First: is any of this happening now?" description="Tick anything that applies to the person who is unwell.">
      <ul className="space-y-2">
        {RED_FLAGS.map((f) => (
          <li key={f.id}>
            <label className={clsx('flex cursor-pointer gap-3 rounded-lg border p-3 text-sm', flags.includes(f.id) ? 'border-red-500 bg-red-50' : 'border-slate-200 hover:bg-slate-50')}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-600" checked={flags.includes(f.id)} onChange={() => toggle(f.id)} />
              <span>{f.question}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex justify-end">
        {flags.length ? (
          <Button variant="danger" size="lg" onClick={onEmergency}>Get emergency guidance</Button>
        ) : (
          <Button icon={ArrowRight} onClick={onContinue}>None of these — continue</Button>
        )}
      </div>
    </Card>
  );
}

function AboutStep({ about, setAbout, error, onBack, onContinue }) {
  const age = Number(about.ageYears);
  const canBePregnant = (about.sex === 'female' || about.sex === 'other') && about.ageYears !== '' && age >= 10 && age <= 55;
  return (
    <Card title="About the person who is unwell">
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Who is this check for?</legend>
          <div className="flex gap-2">
            {[['self', 'Me'], ['other', 'Someone else']].map(([v, l]) => (
              <Button key={v} size="sm" variant={about.subject === v ? 'primary' : 'secondary'} aria-pressed={about.subject === v} onClick={() => setAbout({ ...about, subject: v })}>{l}</Button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Age (years)" type="number" inputMode="numeric" min="0" max="120" value={about.ageYears} onChange={(e) => setAbout({ ...about, ageYears: e.target.value })} required />
          {about.ageYears !== '' && age < 2 && (
            <TextField label="and months" type="number" inputMode="numeric" min="0" max="11" value={about.ageMonths} onChange={(e) => setAbout({ ...about, ageMonths: e.target.value })} />
          )}
          <SelectField
            label="Sex"
            options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'other', label: 'Other' }, { value: 'prefer_not_to_say', label: 'Prefer not to say' }]}
            placeholder="Choose…"
            value={about.sex}
            onChange={(e) => setAbout({ ...about, sex: e.target.value, pregnant: false })}
          />
        </div>
        {canBePregnant && <CheckboxField label="Pregnant, or gave birth in the last 6 weeks" checked={about.pregnant} onChange={(e) => setAbout({ ...about, pregnant: e.target.checked })} />}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-between">
          <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>Back</Button>
          <Button icon={ArrowRight} onClick={onContinue}>Continue</Button>
        </div>
      </div>
    </Card>
  );
}

function SymptomsStep({ symptoms, selected, setSelected, error, onEmergency, onBack, onContinue }) {
  const [filter, setFilter] = useState('');
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [textFlags, setTextFlags] = useState(null);
  const extract = useMutation({
    mutationFn: symptomsApi.extract,
    onSuccess: (data) => {
      setFound(data);
      setSelected((prev) => [...new Set([...prev, ...data.symptoms.map((s) => s.id)])]);
      if (data.redFlags.length) setTextFlags(data.redFlags.map((f) => ({ ...f, advice: RED_FLAGS.find((r) => r.id === f.id)?.advice })));
    },
  });
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? symptoms.filter((s) => s.label.toLowerCase().includes(q)) : symptoms;
  }, [filter, symptoms]);
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const labelOf = (id) => symptoms.find((s) => s.id === id)?.label ?? id;

  return (
    <Card title="What symptoms do you have?" description="Choose from the list, or describe them in your own words (English or Nepali).">
      <div className="space-y-5">
        <div>
          <TextAreaField label="Describe how you feel (optional)" rows={2} maxLength={1000} placeholder="e.g. fever for two days and a bad cough, no vomiting" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-2 flex items-center gap-3">
            <Button size="sm" variant="secondary" icon={Sparkles} loading={extract.isPending} disabled={!text.trim()} onClick={() => extract.mutate(text)}>Find symptoms in my description</Button>
            <span className="text-xs text-slate-500">Processed on our server only; nothing is stored.</span>
          </div>
          {extract.isError && <Alert tone="error" className="mt-2">{apiErrorMessage(extract.error)}</Alert>}
          {found && (
            <p className="mt-2 text-sm text-slate-700" role="status">
              {found.symptoms.length ? `Added: ${found.symptoms.map((s) => s.label).join(', ')}.` : 'We could not recognise symptoms in that description — please choose from the list.'}
              {found.negated.length > 0 && ` Not added (you said you don't have): ${found.negated.map((s) => s.label.toLowerCase()).join(', ')}.`} Check the list below.
              {found.negatedRedFlags?.length > 0 && (
                <span className="mt-1 block font-medium text-slate-900">
                  Not counted as a danger sign, because you wrote that you do not have it: {found.negatedRedFlags.map((f) => `“${f.matched}”`).join(', ')}. If that is wrong, go back to Danger signs.
                </span>
              )}
            </p>
          )}
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap gap-2" aria-label="Selected symptoms">
            {selected.map((id) => (
              <button key={id} type="button" onClick={() => toggle(id)} className="rounded-full bg-brand-700 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800" aria-label={`Remove ${labelOf(id)}`}>
                {labelOf(id)} ×
              </button>
            ))}
          </div>
        )}

        <div>
          <TextField label="Search symptoms" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. cough" />
          <div className="mt-3 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {visible.map((s) => (
              <label key={s.id} className={clsx('flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm', selected.includes(s.id) ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} />
                {s.label}
              </label>
            ))}
            {visible.length === 0 && <p className="text-sm text-slate-600">No symptoms match "{filter}".</p>}
          </div>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-between">
          <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>Back</Button>
          <Button icon={ArrowRight} onClick={onContinue}>Continue</Button>
        </div>
      </div>

      {textFlags && (
        <Modal open onClose={() => setTextFlags(null)} title="Is this happening now?" description="Your description mentions a possible danger sign.">
          <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">
            {textFlags.map((f) => (
              <li key={f.id}>"{f.matched}" — {f.question}</li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setTextFlags(null)}>No, not now</Button>
            <Button variant="danger" onClick={() => onEmergency(textFlags)}>Yes — get emergency guidance</Button>
          </div>
        </Modal>
      )}
    </Card>
  );
}
