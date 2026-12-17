import { Alert, Button, PageHeader } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { DoctorOverviewWidgets } from './DoctorOverviewWidgets.jsx';

const STATUS_MESSAGES = {
  draft: { tone: 'info', title: 'Complete your profile to get verified', text: 'Add your qualifications and upload your Nepal Medical Council certificate, then submit for verification. Until then you are not listed and cannot issue prescriptions.' },
  pending: { tone: 'info', title: 'Verification in progress', text: 'An administrator is reviewing your credentials. You will be notified by email.' },
  rejected: { tone: 'error', title: 'Verification was not approved', text: 'Review the administrator’s note on your profile page, update your details and submit again.' },
  suspended: { tone: 'error', title: 'Your professional account is suspended', text: 'Contact the platform administrator.' },
};

export default function DoctorOverviewPage() {
  useDocumentTitle('Doctor dashboard');
  const { user, account } = useAuth();
  const status = account?.profiles?.practitioner?.verificationStatus;
  const message = STATUS_MESSAGES[status];
  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${user?.name}`} description="Your schedule, patients and prescriptions." />
      {message && (
        <Alert tone={message.tone} title={message.title} action={status !== 'suspended' && <Button size="sm" to="/doctor/profile">Open profile</Button>}>
          {message.text}
        </Alert>
      )}
      <DoctorOverviewWidgets verified={status === 'verified'} />
    </div>
  );
}
