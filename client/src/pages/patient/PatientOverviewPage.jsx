import { Activity, CalendarDays, ClipboardList, Siren } from 'lucide-react';
import { Button, Card, PageHeader } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { PatientOverviewWidgets } from './PatientOverviewWidgets.jsx';

export default function PatientOverviewPage() {
  useDocumentTitle('My health');
  const { user } = useAuth();
  return (
    <div className="space-y-6">
      <PageHeader title={`Namaste, ${user?.name?.split(' ')[0] ?? ''}`} description="Your appointments, prescriptions, reminders and records in one place." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <QuickAction to="/patient/assessments/new" icon={Activity} title="Check symptoms" text="Preliminary guidance on how urgently to seek care." />
        <QuickAction to="/doctors" icon={CalendarDays} title="Book a doctor" text="Search verified doctors and request an appointment." />
        <QuickAction to="/patient/prescriptions" icon={ClipboardList} title="Prescriptions" text="View, download or send to a pharmacy." />
        <QuickAction to="/emergency" icon={Siren} title="Emergency" text="Instructions, emergency numbers and nearby hospitals." tone="red" />
      </div>
      <PatientOverviewWidgets />
    </div>
  );
}

function QuickAction({ to, icon: Icon, title, text, tone }) {
  return (
    <Card className={tone === 'red' ? 'border-red-200' : undefined} bodyClassName="p-4">
      <Icon className={tone === 'red' ? 'h-6 w-6 text-red-600' : 'h-6 w-6 text-brand-700'} aria-hidden="true" />
      <p className="mt-2 font-semibold">{title}</p>
      <p className="mt-1 text-sm text-slate-600">{text}</p>
      <Button to={to} variant={tone === 'red' ? 'danger' : 'secondary'} size="sm" className="mt-3">Open</Button>
    </Card>
  );
}
