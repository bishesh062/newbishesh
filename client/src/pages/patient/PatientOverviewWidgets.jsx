/** Patient dashboard: today's doses and upcoming appointments. */
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, CalendarDays } from 'lucide-react';
import { Button, Card, LoadingBlock } from '../../components/ui/index.js';
import { AppointmentRow } from '../../components/care/AppointmentSummary.jsx';
import { appointmentsApi } from '../../services/care.js';
import { medicationsApi, medicineName } from '../../services/medications.js';
import { DoseStatus } from '../../components/care/DoseStatus.jsx';

export function PatientOverviewWidgets() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <TodaysDoses />
      <UpcomingAppointments />
    </div>
  );
}

function TodaysDoses() {
  const today = useQuery({ queryKey: ['medications', 'today'], queryFn: medicationsApi.today, refetchInterval: 60_000 });
  const doses = today.data?.doses ?? [];
  const open = doses.filter((d) => !['taken', 'skipped'].includes(d.status));
  const taken = doses.filter((d) => d.status === 'taken').length;
  return (
    <Card title="Today’s medicines" actions={<Button to="/patient/medications" variant="secondary" size="sm">Medications</Button>} bodyClassName="p-0">
      {today.isPending && <LoadingBlock />}
      {today.isError && <p className="px-5 py-4 text-sm text-slate-600">Your doses could not be loaded right now.</p>}
      {today.data &&
        (doses.length ? (
          <>
            <p className="px-5 pt-4 text-sm text-slate-600">{taken} of {doses.length} dose{doses.length === 1 ? '' : 's'} marked as taken today.</p>
            <ul className="divide-y divide-slate-100">
              {open.slice(0, 4).map((d) => (
                <li key={`${d.scheduleId}:${d.scheduledFor}`} className="flex items-center gap-3 px-5 py-3">
                  <time dateTime={d.scheduledFor} className="w-12 font-semibold tabular-nums">{d.time}</time>
                  <span className="min-w-0 flex-1 truncate text-sm">{medicineName(d.medicine)} · {d.dose}</span>
                  <DoseStatus status={d.status} />
                </li>
              ))}
            </ul>
            {!open.length && <p className="px-5 pb-4 text-sm text-slate-700">All of today’s doses are recorded.</p>}
          </>
        ) : (
          <div className="flex items-start gap-3 px-5 py-4 text-sm text-slate-600">
            <AlarmClock className="h-5 w-5 text-slate-400" aria-hidden="true" />
            <p>No doses scheduled today. You can set up reminders from your prescriptions.</p>
          </div>
        ))}
    </Card>
  );
}

function UpcomingAppointments() {
  const upcoming = useQuery({ queryKey: ['my-appointments', 'upcoming', 'overview'], queryFn: () => appointmentsApi.mine({ scope: 'upcoming', limit: 3 }) });
  return (
    <Card title="Upcoming appointments" actions={<Button to="/patient/appointments" variant="secondary" size="sm">All appointments</Button>}>
      {upcoming.isPending && <LoadingBlock />}
      {upcoming.isError && <p className="text-sm text-slate-600">Your appointments could not be loaded right now.</p>}
      {upcoming.data &&
        (upcoming.data.items.length ? (
          <div className="space-y-3">{upcoming.data.items.map((a) => <AppointmentRow key={a.id} a={a} to={`/patient/appointments/${a.id}`} />)}</div>
        ) : (
          <div className="flex items-start gap-3 text-sm text-slate-600">
            <CalendarDays className="h-5 w-5 text-slate-400" aria-hidden="true" />
            <p>No upcoming appointments.</p>
          </div>
        ))}
    </Card>
  );
}
