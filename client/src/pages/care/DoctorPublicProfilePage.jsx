import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarDays, Globe2, MapPin, Stethoscope } from 'lucide-react';
import clsx from 'clsx';
import { Alert, Button, Card, CheckboxField, DemoBadge, EmptyState, ErrorState, LoadingBlock, SelectField, TextAreaField, VerifiedBadge } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorCode, apiErrorMessage } from '../../services/api.js';
import { appointmentsApi, symptomsApi } from '../../services/care.js';
import { DAY_NAMES, doctorsApi } from '../../services/doctors.js';
import { patientsApi } from '../../services/patients.js';
import { formatDate, formatNPR, formatTime, toDateInputValue } from '../../utils/format.js';

export default function DoctorPublicProfilePage() {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['doctor-public', id], queryFn: () => doctorsApi.publicProfile(id) });
  const d = query.data;
  useDocumentTitle(d ? d.displayName : 'Doctor');
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <div className="container-page py-8"><ErrorState error={query.error} onRetry={query.refetch} /></div>;
  return (
    <div className="container-page py-8">
      <Link to="/doctors" className="text-sm text-brand-700 hover:underline">← All doctors</Link>
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_26rem]">
        <div className="space-y-6">
          <Card>
            <div className="flex flex-col gap-4 sm:flex-row">
              {d.photoUrl ? <img src={d.photoUrl} alt="" className="h-28 w-28 rounded-full object-cover" /> : <span className="flex h-28 w-28 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Stethoscope className="h-12 w-12" aria-hidden="true" /></span>}
              <div>
                <h1 className="text-2xl font-bold">{d.title ? `${d.title} ` : ''}{d.displayName}</h1>
                <p className="text-slate-600">{d.specialization}</p>
                <div className="mt-2 flex flex-wrap gap-2">{d.verified && <VerifiedBadge demo={d.isDemoData} />}<DemoBadge show={d.isDemoData} /></div>
                <p className="mt-2 text-sm text-slate-600">{d.licenseCouncil} registration no. {d.licenseNumber}</p>
                {d.isDemoData && <p className="mt-1 text-xs text-violet-700">Demo profile for development — not a real doctor.</p>}
              </div>
            </div>
            {d.bio && <p className="mt-4 whitespace-pre-wrap text-slate-700">{d.bio}</p>}
          </Card>
          <Card title="Details">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Consultation fee</dt><dd>{d.consultationFee != null ? formatNPR(d.consultationFee) : 'Not listed'}</dd></div>
              <div><dt className="text-slate-500">Experience</dt><dd>{d.experienceYears != null ? `${d.experienceYears} years` : '—'}</dd></div>
              <div><dt className="text-slate-500">Languages</dt><dd>{d.languages?.length ? d.languages.join(', ') : '—'}</dd></div>
              <div><dt className="text-slate-500">Consultations</dt><dd>{d.consultationModes.map((m) => (m === 'online' ? 'Online' : 'In person')).join(', ')}</dd></div>
              {d.practiceAddress?.district && <div><dt className="text-slate-500">Practice</dt><dd className="flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{[d.practiceAddress.municipality, d.practiceAddress.district].filter(Boolean).join(', ')}</dd></div>}
            </dl>
            {d.qualifications.length > 0 && (
              <>
                <h3 className="mt-5 text-sm font-semibold">Qualifications</h3>
                <ul className="mt-1 list-disc pl-5 text-sm">{d.qualifications.map((q, i) => <li key={i}>{q.degree}{q.institution ? `, ${q.institution}` : ''}{q.year ? ` (${q.year})` : ''}</li>)}</ul>
              </>
            )}
            {d.affiliations.length > 0 && (
              <>
                <h3 className="mt-5 text-sm font-semibold">Hospitals</h3>
                <ul className="mt-1 space-y-1 text-sm">{d.affiliations.map((a) => <li key={a.id} className="flex items-center gap-1.5"><Building2 className="h-4 w-4 text-slate-500" aria-hidden="true" /><Link to={`/hospitals/${a.organization.id}`} className="text-brand-700 hover:underline">{a.organization.name}</Link>{a.organization.district ? <span className="text-slate-500">· {a.organization.district}</span> : null}</li>)}</ul>
              </>
            )}
            {d.availability.length > 0 && (
              <>
                <h3 className="mt-5 text-sm font-semibold">Weekly hours</h3>
                <ul className="mt-1 text-sm text-slate-700">{d.availability.map((a) => <li key={a.id}>{DAY_NAMES[a.dayOfWeek]} {a.startTime}–{a.endTime} · {a.mode === 'online' ? 'Online' : 'In person'}{a.organization ? ` · ${a.organization.name}` : ''}</li>)}</ul>
              </>
            )}
          </Card>
        </div>
        <BookingCard doctor={d} />
      </div>
    </div>
  );
}

function BookingCard({ doctor }) {
  const { isAuthenticated, hasRole, user, reloadAccount } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState('');
  const [assessmentId, setAssessmentId] = useState('');
  const [share, setShare] = useState(false);
  const slotsQuery = useQuery({ queryKey: ['slots', doctor.id], queryFn: () => appointmentsApi.slots(doctor.id), refetchInterval: 60_000 });
  const isPatient = hasRole('patient');
  const history = useQuery({ queryKey: ['assessments', 'for-booking'], queryFn: () => symptomsApi.history({ limit: 10 }), enabled: isPatient });
  const book = useMutation({
    mutationFn: () => appointmentsApi.book({ practitionerProfileId: doctor.id, startAt: selected.startAt, mode: selected.mode, ...(reason.trim() ? { reason: reason.trim() } : {}), ...(assessmentId ? { symptomAssessmentId: assessmentId } : {}), shareHealthInformation: share }),
    onSuccess: (a) => {
      queryClient.invalidateQueries({ queryKey: ['slots', doctor.id] });
      navigate(`/patient/appointments/${a.id}`, { state: { justBooked: true } });
    },
    onError: (err) => {
      if (['SLOT_TAKEN', 'SLOT_UNAVAILABLE'].includes(apiErrorCode(err))) {
        setSelected(null);
        slotsQuery.refetch();
      }
    },
  });
  const addPatientProfile = useMutation({ mutationFn: patientsApi.createProfile, onSuccess: () => reloadAccount() });

  const byDay = useMemo(() => {
    const groups = new Map();
    for (const s of slotsQuery.data ?? []) {
      const key = toDateInputValue(s.startAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return [...groups.entries()];
  }, [slotsQuery.data]);
  const [day, setDay] = useState(null);
  const activeDay = day ?? byDay[0]?.[0];

  return (
    <Card title="Book an appointment" className="h-fit lg:sticky lg:top-20">
      {slotsQuery.isPending && <LoadingBlock label="Loading available times…" />}
      {slotsQuery.isError && <ErrorState error={slotsQuery.error} onRetry={slotsQuery.refetch} />}
      {slotsQuery.data && byDay.length === 0 && <EmptyState icon={CalendarDays} title="No times available in the next two weeks" description="The doctor has not published sessions for this period." />}
      {byDay.length > 0 && (
        <div className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Choose a day">
            {byDay.map(([key, slots]) => (
              <button key={key} type="button" aria-pressed={key === activeDay} onClick={() => { setDay(key); setSelected(null); }} className={clsx('shrink-0 rounded-lg border px-3 py-2 text-center text-xs', key === activeDay ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 hover:bg-slate-50')}>
                <span className="block font-semibold">{formatDate(slots[0].startAt, { weekday: 'short' })}</span>
                <span className="block">{formatDate(slots[0].startAt, { day: 'numeric', month: 'short' })}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(byDay.find(([k]) => k === activeDay)?.[1] ?? []).map((s) => (
              <button key={s.startAt + s.mode} type="button" aria-pressed={selected?.startAt === s.startAt} onClick={() => setSelected(s)} className={clsx('rounded-md border px-2 py-1.5 text-sm', selected?.startAt === s.startAt ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 hover:border-brand-500')}>
                {formatTime(s.startAt)}
                {s.mode === 'online' && <Globe2 className="ml-1 inline h-3.5 w-3.5" aria-label="online" />}
              </button>
            ))}
          </div>
          {selected && (
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <p className="text-sm">
                <span className="font-medium">{formatDate(selected.startAt, { weekday: 'long', day: 'numeric', month: 'long' })} at {formatTime(selected.startAt)}</span>
                <span className="block text-slate-600">{selected.mode === 'online' ? 'Online — the doctor will share a link or call you' : selected.organization ? `At ${selected.organization.name}` : 'At the doctor’s practice'}{doctor.consultationFee != null ? ` · ${formatNPR(doctor.consultationFee)}` : ''}</span>
              </p>
              {!isAuthenticated ? (
                <Button to={`/login?next=${encodeURIComponent(location.pathname)}`} className="w-full">Sign in to book</Button>
              ) : !isPatient ? (
                <div className="space-y-2">
                  <Alert tone="info">To book appointments, add a patient profile to your account.</Alert>
                  {addPatientProfile.isError && <Alert tone="error">{apiErrorMessage(addPatientProfile.error)}</Alert>}
                  <Button className="w-full" loading={addPatientProfile.isPending} onClick={() => addPatientProfile.mutate()}>Add patient profile</Button>
                </div>
              ) : !user?.emailVerified ? (
                <Alert tone="warning">Please verify your email address before booking. Check your inbox, or resend the link from the banner at the top of your dashboard.</Alert>
              ) : (
                <>
                  <TextAreaField label="Reason for visit (optional)" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint="Only you and the doctor can see this." />
                  {history.data?.items.length > 0 && (
                    <SelectField label="Attach a saved symptom check (optional)" placeholder="None" value={assessmentId} onChange={(e) => setAssessmentId(e.target.value)} options={history.data.items.map((a) => ({ value: a.id, label: `${formatDate(a.createdAt)} — ${a.result.headline}` }))} />
                  )}
                  <CheckboxField
                    label="Share my medical profile, documents, prescriptions and visit notes with this doctor"
                    hint="Access ends 30 days after the appointment. You can withdraw it any time under Privacy & consent."
                    checked={share}
                    onChange={(e) => setShare(e.target.checked)}
                  />
                  {book.isError && <Alert tone="error">{apiErrorMessage(book.error)}</Alert>}
                  <Button className="w-full" loading={book.isPending} onClick={() => book.mutate()}>Request appointment</Button>
                  <p className="text-xs text-slate-500">The doctor confirms the request. You will be notified.</p>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
