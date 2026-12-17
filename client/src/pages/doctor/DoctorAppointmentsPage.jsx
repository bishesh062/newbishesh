import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, TextField } from '../../components/ui/index.js';
import { AppointmentRow } from '../../components/care/AppointmentSummary.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { APPOINTMENT_STATUS_LABELS, appointmentsApi } from '../../services/care.js';
import { formatDate, toDateInputValue } from '../../utils/format.js';

export default function DoctorAppointmentsPage() {
  useDocumentTitle('Appointments');
  const [from, setFrom] = useState(toDateInputValue());
  const [to, setTo] = useState(() => toDateInputValue(new Date(Date.now() + 14 * 86_400_000)));
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['doctor-appointments', from, to, status, page],
    queryFn: () => appointmentsApi.doctor({ page, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(status ? { status } : {}) }),
    placeholderData: keepPreviousData,
  });
  const groups = new Map();
  for (const a of query.data?.items ?? []) {
    const key = toDateInputValue(a.startAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Appointments" description="Confirm new requests promptly — requests not confirmed before their time are cancelled automatically." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextField label="From" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        <TextField label="To" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        <SelectField label="Status" options={Object.entries(APPOINTMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))} placeholder="All" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (groups.size ? (
          <div className="space-y-6">
            {[...groups.entries()].map(([day, list]) => (
              <section key={day}>
                <h2 className="mb-2 text-sm font-semibold text-slate-700">{formatDate(list[0].startAt, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
                <div className="space-y-2">{list.map((a) => <AppointmentRow key={a.id} a={a} perspective="doctor" to={`/doctor/appointments/${a.id}`} />)}</div>
              </section>
            ))}
          </div>
        ) : (
          <EmptyState icon={CalendarDays} title="No appointments in this period" />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
