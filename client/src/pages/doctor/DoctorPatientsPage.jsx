import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { Badge, DataTable, EmptyState, ErrorState, LoadingBlock, PageHeader, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { careApi } from '../../services/care.js';
import { formatDate } from '../../utils/format.js';

export default function DoctorPatientsPage() {
  useDocumentTitle('Patients');
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const query = useQuery({ queryKey: ['care-patients'], queryFn: careApi.patients });
  const rows = (query.data ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Patients" description="Patients you have appointments with, and patients who share health information with you." />
      <div className="mb-4 max-w-sm"><TextField label="Search by name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (rows.length ? (
          <DataTable
            caption="Patients"
            rows={rows}
            onRowClick={(p) => navigate(`/doctor/patients/${p.id}`)}
            rowLabel={(p) => p.name}
            columns={[
              { key: 'name', header: 'Name', render: (p) => <span className="font-medium text-brand-800">{p.name}</span> },
              { key: 'visits', header: 'Appointments', render: (p) => p.appointmentCount },
              { key: 'last', header: 'Last appointment', render: (p) => (p.lastAppointment ? formatDate(p.lastAppointment) : '—') },
              { key: 'shared', header: 'Shared with you', render: (p) => (p.sharedScopes?.length ? <Badge tone="blue">{p.sharedScopes.length} type(s){p.consentExpiresAt ? ` until ${formatDate(p.consentExpiresAt)}` : ''}</Badge> : <span className="text-slate-500">Nothing</span>) },
            ]}
          />
        ) : (
          <EmptyState icon={Users} title="No patients yet" />
        ))}
    </div>
  );
}
