import { useQuery } from '@tanstack/react-query';
import { Building2, CalendarDays, ClipboardCheck, Pill, ShoppingBag, Stethoscope, Users, Activity } from 'lucide-react';
import { Button, Card, ErrorState, LoadingBlock, StatCard } from '../../components/ui/index.js';
import { adminApi } from '../../services/admin.js';

export function AdminOverviewWidgets() {
  const { data, isPending, isError, error, refetch } = useQuery({ queryKey: ['admin-stats'], queryFn: adminApi.stats });
  if (isPending) return <LoadingBlock />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;
  const pendingTotal = data.pending.doctors + data.pending.organizations;
  return (
    <div className="space-y-6">
      <Card
        title="Verification queue"
        description="Doctors and organizations waiting for review. Check every credential against the issuing authority before approving."
        actions={<Button to="/admin/verifications" size="sm" icon={ClipboardCheck}>Review queue</Button>}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard label="Doctors awaiting review" value={data.pending.doctors} icon={Stethoscope} tone={data.pending.doctors ? 'amber' : 'brand'} />
          <StatCard label="Organizations awaiting review" value={data.pending.organizations} icon={Building2} tone={data.pending.organizations ? 'amber' : 'brand'} />
        </div>
        {pendingTotal === 0 && <p className="mt-3 text-sm text-slate-600">Nothing is waiting for review.</p>}
      </Card>
      <section aria-labelledby="totals-heading">
        <h2 id="totals-heading" className="mb-3 text-lg font-semibold">Platform totals</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Patients" value={data.totals.patients} icon={Users} />
          <StatCard label="Doctors" value={data.totals.doctors} hint={`${data.totals.verifiedDoctors} verified`} icon={Stethoscope} />
          <StatCard label="Hospitals" value={data.totals.hospitals} icon={Building2} />
          <StatCard label="Pharmacies" value={data.totals.pharmacies} icon={Pill} />
        </div>
      </section>
      <section aria-labelledby="activity-heading">
        <h2 id="activity-heading" className="mb-3 text-lg font-semibold">Last 30 days</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="New accounts" value={data.last30Days.newUsers} icon={Users} />
          <StatCard label="Appointments booked" value={data.last30Days.appointments} icon={CalendarDays} />
          <StatCard label="Pharmacy orders" value={data.last30Days.pharmacyOrders} icon={ShoppingBag} />
          <StatCard label="Symptom assessments" value={data.last30Days.symptomAssessments} icon={Activity} />
        </div>
      </section>
    </div>
  );
}
