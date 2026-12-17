import { Card } from '../ui/index.js';
import { formatDate, formatDateTime } from '../../utils/format.js';

const FIELDS = [
  ['chiefComplaint', 'Reason for visit'],
  ['history', 'History'],
  ['examination', 'Examination'],
  ['assessment', 'Doctor’s assessment'],
  ['plan', 'Plan'],
  ['advice', 'Advice for you'],
];
const VITALS = [
  ['bpSystolic', 'BP', (v) => `${v.bpSystolic}/${v.bpDiastolic ?? '–'} mmHg`],
  ['pulse', 'Pulse', (v) => `${v.pulse} /min`],
  ['temperatureC', 'Temperature', (v) => `${v.temperatureC} °C`],
  ['respiratoryRate', 'Breathing rate', (v) => `${v.respiratoryRate} /min`],
  ['spo2', 'SpO₂', (v) => `${v.spo2}%`],
  ['weightKg', 'Weight', (v) => `${v.weightKg} kg`],
  ['heightCm', 'Height', (v) => `${v.heightCm} cm`],
];

/** Read-only view of finalised visit notes. */
export function ConsultationNotesView({ consultation: c, title = 'Visit notes' }) {
  const vitals = c.vitals ?? {};
  const shownVitals = VITALS.filter(([k]) => vitals[k] != null);
  return (
    <Card title={title} description={`${c.doctor?.displayName ?? ''}${c.finalizedAt ? ` · finalised ${formatDateTime(c.finalizedAt)}` : ' · draft'}`}>
      {shownVitals.length > 0 && (
        <dl className="mb-4 grid grid-cols-2 gap-3 rounded-md bg-slate-50 p-3 text-sm sm:grid-cols-4">
          {shownVitals.map(([k, label, fmt]) => (
            <div key={k}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium">{fmt(vitals)}</dd></div>
          ))}
        </dl>
      )}
      <dl className="space-y-3 text-sm">
        {FIELDS.filter(([k]) => c[k]).map(([k, label]) => (
          <div key={k}><dt className="font-medium text-slate-700">{label}</dt><dd className="whitespace-pre-wrap text-slate-800">{c[k]}</dd></div>
        ))}
        {c.followUpDate && <div><dt className="font-medium text-slate-700">Follow-up</dt><dd>{formatDate(c.followUpDate)}</dd></div>}
      </dl>
      {c.amendments?.length > 0 && <p className="mt-3 text-xs text-slate-500">Amended {c.amendments.length} time(s) after finalising; latest reason: {c.amendments.at(-1).reason}</p>}
    </Card>
  );
}
