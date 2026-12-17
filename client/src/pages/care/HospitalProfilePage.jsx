import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ambulance, Link2, Stethoscope } from 'lucide-react';
import { Alert, Badge, Button, Card, DemoBadge, ErrorState, LoadingBlock, Modal, TextAreaField, TextField, VerifiedBadge } from '../../components/ui/index.js';
import { ContactLines, LocationBlock, OpeningHours } from '../../components/care/DirectoryParts.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { doctorsApi } from '../../services/doctors.js';
import { HOSPITAL_TYPES, hospitalsApi } from '../../services/pharmacy.js';
import { formatDate } from '../../utils/format.js';

function RequestAffiliation({ hospital }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [department, setDepartment] = useState('');
  const [message, setMessage] = useState('');
  const affiliations = useQuery({ queryKey: ['doctor-affiliations'], queryFn: doctorsApi.affiliations });
  const existing = affiliations.data?.find((a) => a.organization.id === hospital.id && ['active', 'invited', 'requested'].includes(a.status));
  const request = useMutation({
    mutationFn: () => doctorsApi.requestAffiliation({ organizationId: hospital.id, ...(department ? { department } : {}), ...(message ? { message } : {}) }),
    onSuccess: () => {
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ['doctor-affiliations'] });
    },
  });
  if (affiliations.isPending) return null;
  if (existing) {
    return <Badge tone={existing.status === 'active' ? 'green' : 'amber'} icon={Link2}>{existing.status === 'active' ? 'You are affiliated' : existing.status === 'invited' ? 'Invitation waiting in your portal' : 'Affiliation requested'}</Badge>;
  }
  return (
    <>
      <Button size="sm" variant="secondary" icon={Link2} onClick={() => setOpen(true)}>Request affiliation</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Request to join ${hospital.name}`}
        description="The hospital's administrators will review your request. Once accepted, the hospital appears on your public profile."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={request.isPending} onClick={() => request.mutate()}>Send request</Button>
          </>
        }
      >
        <div className="space-y-3">
          {request.isError && <Alert tone="error">{apiErrorMessage(request.error)}</Alert>}
          <TextField label="Department (optional)" value={department} onChange={(e) => setDepartment(e.target.value)} maxLength={120} />
          <TextAreaField label="Message (optional)" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} />
        </div>
      </Modal>
    </>
  );
}

export default function HospitalProfilePage() {
  const { id } = useParams();
  const { hasRole } = useAuth();
  const query = useQuery({ queryKey: ['hospital', id], queryFn: () => hospitalsApi.get(id) });
  const h = query.data;
  useDocumentTitle(h?.name ?? 'Hospital');

  if (query.isPending) return <div className="container-page py-8"><LoadingBlock /></div>;
  if (query.isError) return <div className="container-page py-8"><ErrorState error={query.error} onRetry={query.refetch} title="Hospital not found" /></div>;
  const emergency = h.details?.emergency ?? {};

  return (
    <div className="container-page space-y-6 py-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-4">
          {h.logoUrl && <img src={h.logoUrl} alt="" className="h-16 w-16 rounded-lg object-cover" />}
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{h.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <VerifiedBadge demo={h.isDemoData} />
              {h.details?.hospitalType && <Badge>{HOSPITAL_TYPES[h.details.hospitalType] ?? h.details.hospitalType}</Badge>}
              <DemoBadge show={h.isDemoData} />
            </div>
          </div>
        </div>
        {hasRole('doctor') && <RequestAffiliation hospital={h} />}
      </header>

      {h.isDemoData && <Alert tone="warning" title="Demonstration data">This hospital is sample data for testing the platform. It is not a real, verified facility.</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {h.description && <Card title="About"><p className="whitespace-pre-line text-sm text-slate-700">{h.description}</p></Card>}

          <Card title="Emergency service" description="Reported by the hospital. It does not show live bed or staff availability.">
            {emergency.available ? (
              <div className="space-y-2 text-sm">
                <p className="flex items-center gap-2 font-medium text-red-700"><Ambulance className="h-5 w-5" aria-hidden="true" />Emergency department{emergency.is24x7 ? ' — open 24 hours' : ''}</p>
                {emergency.phone && <p>Emergency phone: <a className="font-semibold text-red-700" href={`tel:${emergency.phone}`}>{emergency.phone}</a></p>}
                {emergency.notes && <p className="text-slate-700">{emergency.notes}</p>}
                {emergency.lastConfirmedAt && <p className="text-xs text-slate-500">Last updated by the hospital on {formatDate(emergency.lastConfirmedAt)}.</p>}
              </div>
            ) : (
              <p className="text-sm text-slate-600">This hospital has not listed an emergency department. In an emergency, go to the <Link className="text-brand-700 underline" to="/emergency">Emergency page</Link>.</p>
            )}
          </Card>

          {(h.details?.departments?.length > 0 || h.details?.services?.length > 0) && (
            <Card title="Departments and services">
              {h.details.departments.length > 0 && (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {h.details.departments.map((d) => (
                    <li key={d.id} className="rounded-md border border-slate-200 p-3 text-sm">
                      <p className="font-medium">{d.name}</p>
                      {d.description && <p className="text-slate-600">{d.description}</p>}
                      {d.phone && <a className="text-brand-700" href={`tel:${d.phone}`}>{d.phone}</a>}
                    </li>
                  ))}
                </ul>
              )}
              {h.details.services.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">{h.details.services.map((s) => <Badge key={s} tone="brand">{s}</Badge>)}</div>
              )}
            </Card>
          )}

          <Card title="Doctors" description="Verified doctors affiliated with this hospital.">
            {h.doctors.length ? (
              <ul className="grid gap-3 sm:grid-cols-2">
                {h.doctors.map((d) => (
                  <li key={d.id}>
                    <Link to={`/doctors/${d.id}`} className="flex items-center gap-3 rounded-md border border-slate-200 p-3 hover:border-brand-300">
                      {d.photoUrl ? <img src={d.photoUrl} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Stethoscope className="h-5 w-5" aria-hidden="true" /></span>}
                      <span className="min-w-0 text-sm">
                        <span className="block font-medium">{d.title ? `${d.title} ` : ''}{d.displayName}</span>
                        <span className="block text-slate-600">{d.specialization}{d.department ? ` · ${d.department}` : ''}</span>
                      </span>
                      <DemoBadge show={d.isDemoData} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600">No affiliated doctors are listed yet.</p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Contact"><ContactLines contact={h.contact} /></Card>
          <Card title="Location"><LocationBlock name={h.name} address={h.address} location={h.location} /></Card>
          <Card title="Opening hours"><OpeningHours is24x7={h.is24x7} hours={h.operatingHours} /></Card>
        </div>
      </div>
    </div>
  );
}
