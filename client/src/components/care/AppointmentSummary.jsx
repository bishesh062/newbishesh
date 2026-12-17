import { Link } from 'react-router';
import { Building2, CalendarDays, Globe2, MapPin } from 'lucide-react';
import { Badge, DemoBadge, StatusBadge } from '../ui/index.js';
import { APPOINTMENT_STATUS_LABELS } from '../../services/care.js';
import { formatDate, formatNPR, formatTime } from '../../utils/format.js';

export function AppointmentStatus({ status }) {
  return <StatusBadge status={status} label={APPOINTMENT_STATUS_LABELS[status]} />;
}

export function AppointmentWhen({ a }) {
  return (
    <span>
      {formatDate(a.startAt, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}, {formatTime(a.startAt)}–{formatTime(a.endAt)}
    </span>
  );
}

/** One appointment in a list. `perspective` decides whose name is shown. */
export function AppointmentRow({ a, to, perspective = 'patient' }) {
  return (
    <Link to={to} className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 hover:border-brand-300 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium text-slate-900">{perspective === 'patient' ? `${a.doctor.title ? `${a.doctor.title} ` : ''}${a.doctor.displayName}` : a.patient.name}</p>
        <p className="flex items-center gap-1.5 text-sm text-slate-600"><CalendarDays className="h-4 w-4" aria-hidden="true" /><AppointmentWhen a={a} /></p>
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          {a.mode === 'online' ? <><Globe2 className="h-3.5 w-3.5" aria-hidden="true" />Online</> : a.organization?.name ? <><Building2 className="h-3.5 w-3.5" aria-hidden="true" />{a.organization.name}</> : <><MapPin className="h-3.5 w-3.5" aria-hidden="true" />Doctor’s practice</>}
          {perspective === 'patient' && a.doctor.specialization ? ` · ${a.doctor.specialization}` : ''}
          {perspective !== 'patient' && a.reason ? ` · ${a.reason}` : ''}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <DemoBadge show={a.isDemoData} />
        {a.sharedHealthInformation && perspective === 'doctor' && <Badge tone="blue">Shared records</Badge>}
        <AppointmentStatus status={a.status} />
      </div>
    </Link>
  );
}

export function AppointmentDetails({ a, perspective }) {
  return (
    <dl className="grid gap-4 text-sm sm:grid-cols-2">
      <div><dt className="text-slate-500">When</dt><dd className="font-medium"><AppointmentWhen a={a} /></dd></div>
      <div><dt className="text-slate-500">Status</dt><dd><AppointmentStatus status={a.status} /></dd></div>
      {perspective === 'patient' ? (
        <div><dt className="text-slate-500">Doctor</dt><dd><Link className="text-brand-700 hover:underline" to={`/doctors/${a.doctor.profileId}`}>{a.doctor.title ? `${a.doctor.title} ` : ''}{a.doctor.displayName}</Link>{a.doctor.specialization ? ` · ${a.doctor.specialization}` : ''}</dd></div>
      ) : (
        <div><dt className="text-slate-500">Patient</dt><dd><Link className="text-brand-700 hover:underline" to={`/doctor/patients/${a.patient.id}`}>{a.patient.name}</Link>{a.patient.phone ? ` · ${a.patient.phone}` : ''}</dd></div>
      )}
      <div><dt className="text-slate-500">Where</dt><dd>{a.mode === 'online' ? 'Online (link or phone call from the doctor)' : a.organization?.name ? `${a.organization.name}${a.organization.district ? `, ${a.organization.district}` : ''}` : 'Doctor’s practice'}</dd></div>
      <div><dt className="text-slate-500">Reference</dt><dd className="font-mono">{a.referenceCode}</dd></div>
      <div><dt className="text-slate-500">Fee</dt><dd>{a.fee != null ? `${formatNPR(a.fee)} (paid at the visit)` : '—'}</dd></div>
      {a.reason && <div className="sm:col-span-2"><dt className="text-slate-500">Reason for visit</dt><dd className="whitespace-pre-wrap">{a.reason}</dd></div>}
      {a.meetingDetails && <div className="sm:col-span-2"><dt className="text-slate-500">Details from the doctor</dt><dd className="whitespace-pre-wrap">{a.meetingDetails}</dd></div>}
      {a.cancellation && <div className="sm:col-span-2"><dt className="text-slate-500">Cancelled</dt><dd>{a.cancellation.role === 'system' ? 'Automatically' : `By the ${a.cancellation.role}`}{a.cancellation.reason ? ` — ${a.cancellation.reason}` : ''}</dd></div>}
    </dl>
  );
}
