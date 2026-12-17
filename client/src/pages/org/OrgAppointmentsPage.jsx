import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, TextField } from '../../components/ui/index.js';
import { AppointmentStatus } from '../../components/care/AppointmentSummary.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { APPOINTMENT_STATUS_LABELS, appointmentsApi } from '../../services/care.js';
import { formatDate, formatTime, toDateInputValue } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

export default function OrgAppointmentsPage() {
  useDocumentTitle('Appointments');
  const { orgId } = useOrganization();
  const [from, setFrom] = useState(toDateInputValue());
  const [to, setTo] = useState(() => toDateInputValue(new Date(Date.now() + 7 * 86_400_000)));
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['org-appointments', orgId, from, to, status, page],
    queryFn: () => appointmentsApi.organization(orgId, { page, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(status ? { status } : {}) }),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="Appointments at this hospital" description="Scheduling information for sessions doctors hold here. Reasons for visits and other health details are visible only to the patient and their doctor." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <TextField label="From" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        <TextField label="To" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        <SelectField label="Status" placeholder="All" options={Object.entries(APPOINTMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} />
      </div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <DataTable
            caption="Appointments"
            rows={query.data.items}
            columns={[
              { key: 'date', header: 'Date', render: (a) => formatDate(a.startAt) },
              { key: 'time', header: 'Time', render: (a) => `${formatTime(a.startAt)}–${formatTime(a.endAt)}` },
              { key: 'doctor', header: 'Doctor', render: (a) => a.doctor.displayName },
              { key: 'patient', header: 'Patient', render: (a) => a.patient.name },
              { key: 'ref', header: 'Reference', render: (a) => <span className="font-mono text-xs">{a.referenceCode}</span> },
              { key: 'status', header: 'Status', render: (a) => <AppointmentStatus status={a.status} /> },
            ]}
          />
        ) : (
          <EmptyState icon={CalendarDays} title="No appointments in this period" />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
