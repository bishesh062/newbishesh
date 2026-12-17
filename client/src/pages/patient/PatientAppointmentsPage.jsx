import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, Search } from 'lucide-react';
import { Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, Tabs } from '../../components/ui/index.js';
import { AppointmentRow } from '../../components/care/AppointmentSummary.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { appointmentsApi } from '../../services/care.js';

export default function PatientAppointmentsPage() {
  useDocumentTitle('Appointments');
  const [scope, setScope] = useState('upcoming');
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['my-appointments', scope, page], queryFn: () => appointmentsApi.mine({ scope, page }), placeholderData: keepPreviousData });
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Appointments" actions={<Button to="/doctors" icon={Search}>Book with a doctor</Button>} />
      <Tabs tabs={[{ key: 'upcoming', label: 'Upcoming' }, { key: 'past', label: 'Past & cancelled' }]} value={scope} onChange={(s) => { setScope(s); setPage(1); }} label="Appointments" />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <div className="space-y-3">{query.data.items.map((a) => <AppointmentRow key={a.id} a={a} to={`/patient/appointments/${a.id}`} />)}</div>
        ) : (
          <EmptyState icon={CalendarDays} title={scope === 'upcoming' ? 'No upcoming appointments' : 'No past appointments'} action={scope === 'upcoming' ? <Button to="/doctors">Find a doctor</Button> : null} />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}
