import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Alert, Button, Card, ErrorState, LoadingBlock, Modal, PageHeader, StatusBadge, TextAreaField } from '../../components/ui/index.js';
import { AppointmentDetails } from '../../components/care/AppointmentSummary.jsx';
import { AssessmentResult, LevelBadge } from '../../components/care/AssessmentResult.jsx';
import { ConsultationEditor } from './ConsultationEditor.jsx';
import { PrescriptionWriter } from './PrescriptionWriter.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useNow } from '../../hooks/useNow.js';
import { apiErrorMessage } from '../../services/api.js';
import { appointmentsApi, consultationsApi, prescriptionsApi } from '../../services/care.js';
import { formatDate } from '../../utils/format.js';

const EARLY_MS = 30 * 60_000;

export default function DoctorAppointmentDetailPage() {
  useDocumentTitle('Appointment');
  const { id } = useParams();
  const { account } = useAuth();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const [text, setText] = useState('');
  const [showAssessment, setShowAssessment] = useState(false);
  const [writing, setWriting] = useState(false);
  const now = useNow();
  const query = useQuery({ queryKey: ['appointment', id], queryFn: () => appointmentsApi.get(id) });
  const a = query.data;
  const clinicalOpen = Boolean(a && ['confirmed', 'completed'].includes(a.status) && now >= new Date(a.startAt).getTime() - EARLY_MS);
  const notes = useQuery({ queryKey: ['consultation', id], queryFn: () => consultationsApi.get(id), enabled: clinicalOpen });
  const prescriptions = useQuery({ queryKey: ['appointment-prescriptions', id], queryFn: () => prescriptionsApi.forAppointment(id), enabled: Boolean(a) });
  const assessment = useQuery({ queryKey: ['appointment-assessment', id], queryFn: () => appointmentsApi.assessment(id), enabled: Boolean(a?.symptomAssessmentId) });
  const act = useMutation({
    mutationFn: ({ action, body }) => appointmentsApi.act(id, action, body),
    onSuccess: (data) => {
      queryClient.setQueryData(['appointment', id], data);
      queryClient.invalidateQueries({ queryKey: ['doctor-appointments'] });
      setDialog(null);
      setText('');
    },
  });

  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const started = now >= new Date(a.startAt).getTime();
  const verified = account?.profiles?.practitioner?.verificationStatus === 'verified';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Button to="/doctor/appointments" variant="ghost" size="sm" icon={ArrowLeft}>All appointments</Button>
      <PageHeader
        title={`Appointment with ${a.patient.name}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {a.status === 'pending' && <Button onClick={() => setDialog('confirm')}>Confirm</Button>}
            {['pending', 'confirmed'].includes(a.status) && <Button variant="secondary" onClick={() => setDialog('cancel')}>{a.status === 'pending' ? 'Decline' : 'Cancel'}</Button>}
            {a.status === 'confirmed' && started && (
              <>
                <Button variant="secondary" onClick={() => act.mutate({ action: 'complete' })}>Mark completed</Button>
                <Button variant="ghost" onClick={() => act.mutate({ action: 'no-show' })}>Patient did not attend</Button>
              </>
            )}
          </div>
        }
      />
      {act.isError && !dialog && <Alert tone="error">{apiErrorMessage(act.error)}</Alert>}
      <Card><AppointmentDetails a={a} perspective="doctor" /></Card>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link to={`/doctor/patients/${a.patient.id}`} className="text-brand-700 hover:underline">Patient overview{a.sharedHealthInformation ? ' (shared health information)' : ''}</Link>
      </div>

      {a.symptomAssessmentId && assessment.data && (
        <Card title="Symptom check attached by the patient" actions={<Button size="sm" variant="secondary" onClick={() => setShowAssessment((v) => !v)}>{showAssessment ? 'Hide' : 'Show'}</Button>}>
          <p className="text-sm">{formatDate(assessment.data.createdAt)} — {assessment.data.result.headline} <LevelBadge level={assessment.data.level} /></p>
          <p className="text-xs text-slate-500">Rule-based triage from the patient’s own answers — not a clinical assessment.</p>
          {showAssessment && <div className="mt-4"><AssessmentResult result={assessment.data.result} showDoctorLinks={false} /></div>}
        </Card>
      )}

      {clinicalOpen ? (
        notes.isPending ? <LoadingBlock /> : notes.isError ? <ErrorState error={notes.error} onRetry={notes.refetch} /> : <ConsultationEditor appointmentId={id} consultation={notes.data} />
      ) : (
        ['pending', 'confirmed'].includes(a.status) && <Alert tone="info">Visit notes and prescriptions open 30 minutes before a confirmed appointment.</Alert>
      )}

      <Card title="Prescriptions" actions={clinicalOpen && verified && !writing && <Button size="sm" onClick={() => setWriting(true)}>Write prescription</Button>}>
        {!verified && <Alert tone="info" className="mb-3">Only verified doctors can write prescriptions.</Alert>}
        {writing && (
          <div className="mb-6 rounded-lg border border-brand-200 bg-brand-50/30 p-4">
            <PrescriptionWriter appointmentId={id} onIssued={() => setWriting(false)} />
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setWriting(false)}>Close</Button>
          </div>
        )}
        {prescriptions.data?.length ? (
          <ul className="divide-y divide-slate-100">
            {prescriptions.data.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span><span className="font-mono text-xs">{p.referenceCode} v{p.version}</span> · {p.items.map((i) => i.name).join(', ')}</span>
                <span className="flex items-center gap-2"><StatusBadge status={p.status} /><Button size="sm" variant="secondary" to={`/doctor/prescriptions/${p.id}`}>Open</Button></span>
              </li>
            ))}
          </ul>
        ) : (
          !writing && <p className="text-sm text-slate-600">No prescriptions for this appointment.</p>
        )}
      </Card>

      {dialog && (
        <Modal
          open
          onClose={() => setDialog(null)}
          title={dialog === 'confirm' ? 'Confirm appointment' : a.status === 'pending' ? 'Decline request' : 'Cancel appointment'}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialog(null)}>Back</Button>
              <Button variant={dialog === 'confirm' ? 'primary' : 'danger'} loading={act.isPending} disabled={dialog === 'cancel' && !text.trim()} onClick={() => act.mutate({ action: dialog, body: text.trim() ? (dialog === 'confirm' ? { meetingDetails: text.trim() } : { reason: text.trim() }) : {} })}>
                {dialog === 'confirm' ? 'Confirm' : 'Cancel appointment'}
              </Button>
            </>
          }
        >
          <TextAreaField
            label={dialog === 'confirm' ? (a.mode === 'online' ? 'Meeting link or how you will call (shared with the patient)' : 'Notes for the patient, e.g. room or what to bring (optional)') : 'Reason (required, shared with the patient)'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
          />
          {act.isError && <Alert tone="error" className="mt-2">{apiErrorMessage(act.error)}</Alert>}
        </Modal>
      )}
    </div>
  );
}
