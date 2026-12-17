import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Alert, Button, Card, ConfirmDialog, ErrorState, LoadingBlock, PageHeader, TextAreaField } from '../../components/ui/index.js';
import { AppointmentDetails } from '../../components/care/AppointmentSummary.jsx';
import { ConsultationNotesView } from '../../components/care/ConsultationNotesView.jsx';
import { LevelBadge } from '../../components/care/AssessmentResult.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { appointmentsApi, consultationsApi, prescriptionsApi } from '../../services/care.js';
import { formatDate } from '../../utils/format.js';

export default function PatientAppointmentDetailPage() {
  useDocumentTitle('Appointment');
  const { id } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const query = useQuery({ queryKey: ['appointment', id], queryFn: () => appointmentsApi.get(id) });
  const notes = useQuery({ queryKey: ['consultation', id], queryFn: () => consultationsApi.get(id), enabled: Boolean(query.data && ['confirmed', 'completed'].includes(query.data.status)) });
  const prescriptions = useQuery({ queryKey: ['appointment-prescriptions', id], queryFn: () => prescriptionsApi.forAppointment(id), enabled: Boolean(query.data) });
  const assessment = useQuery({ queryKey: ['appointment-assessment', id], queryFn: () => appointmentsApi.assessment(id), enabled: Boolean(query.data?.symptomAssessmentId) });
  const cancel = useMutation({
    mutationFn: () => appointmentsApi.act(id, 'cancel', reason.trim() ? { reason: reason.trim() } : {}),
    onSuccess: (data) => {
      queryClient.setQueryData(['appointment', id], data);
      queryClient.invalidateQueries({ queryKey: ['my-appointments'] });
      setCancelOpen(false);
    },
  });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const a = query.data;
  const canCancel = ['pending', 'confirmed'].includes(a.status) && new Date(a.startAt) > new Date();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button to="/patient/appointments" variant="ghost" size="sm" icon={ArrowLeft}>All appointments</Button>
      <PageHeader title="Appointment" actions={canCancel && <Button variant="secondary" onClick={() => setCancelOpen(true)}>Cancel appointment</Button>} />
      {location.state?.justBooked && a.status === 'pending' && <Alert tone="success" title="Request sent">The doctor will confirm your appointment. We will notify you.</Alert>}
      {a.status === 'pending' && !location.state?.justBooked && <Alert tone="info">Waiting for the doctor to confirm. Requests that are not confirmed before the appointment time are cancelled automatically.</Alert>}
      <Card><AppointmentDetails a={a} perspective="patient" /></Card>
      {a.symptomAssessmentId && assessment.data && (
        <Card title="Symptom check shared with the doctor">
          <p className="text-sm">{formatDate(assessment.data.createdAt)} — {assessment.data.result.headline} <LevelBadge level={assessment.data.level} /></p>
          <Link className="text-sm text-brand-700 hover:underline" to={`/patient/assessments/${assessment.data.id}`}>View</Link>
        </Card>
      )}
      {notes.data && <ConsultationNotesView consultation={notes.data} />}
      {prescriptions.data?.length > 0 && (
        <Card title="Prescriptions from this visit">
          <ul className="divide-y divide-slate-100">
            {prescriptions.data.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                <span>{p.referenceCode} · v{p.version} · {p.items.map((i) => i.name).join(', ')}</span>
                <Button size="sm" variant="secondary" to={`/patient/prescriptions/${p.id}`}>Open</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ConfirmDialog open={cancelOpen} onClose={() => setCancelOpen(false)} onConfirm={() => cancel.mutate()} loading={cancel.isPending} title="Cancel this appointment?" message="The doctor will be notified and the time becomes available to others." confirmLabel="Cancel appointment" cancelLabel="Keep appointment">
        <TextAreaField label="Reason (optional, shared with the doctor)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        {cancel.isError && <Alert tone="error" className="mt-2">{apiErrorMessage(cancel.error)}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
