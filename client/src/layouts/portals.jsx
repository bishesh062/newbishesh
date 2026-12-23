/**
 * The four role-specific portals. Each declares only the navigation its users can act on.
 */
import { useParams } from 'react-router';
import {
  LayoutDashboard, UserRound, FileText, Activity, CalendarDays, ClipboardList, Wallet, ShieldCheck, ShoppingBag, Stethoscope,
  Building2, Users, ScrollText, Clock, Boxes, Inbox, Link2, BarChart3, BookOpen, Phone, Megaphone, Settings2, ListChecks, Database, AlarmClock,
} from 'lucide-react';
import { DashboardLayout } from './DashboardLayout.jsx';
import { StatusBadge } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.js';

export function PatientPortal() {
  return (
    <DashboardLayout
      portalLabel="Patient portal"
      nav={[
        { to: '/patient', label: 'Overview', icon: LayoutDashboard, end: true },
        { section: 'Health' },
        { to: '/patient/assessments', label: 'Symptom assessments', icon: Activity },
        { to: '/patient/profile', label: 'Medical profile', icon: UserRound },
        { to: '/patient/records', label: 'Documents', icon: FileText },
        { section: 'Care' },
        { to: '/patient/appointments', label: 'Appointments', icon: CalendarDays },
        { to: '/patient/prescriptions', label: 'Prescriptions', icon: ClipboardList },
        { to: '/patient/medications', label: 'Medications', icon: AlarmClock },
        { to: '/patient/orders', label: 'Pharmacy orders', icon: ShoppingBag },
        { section: 'More' },
        { to: '/patient/expenses', label: 'Expenses', icon: Wallet },
        { to: '/patient/privacy', label: 'Privacy & consent', icon: ShieldCheck },
      ]}
    />
  );
}

export function DoctorPortal() {
  const { account } = useAuth();
  const status = account?.profiles?.practitioner?.verificationStatus;
  return (
    <DashboardLayout
      portalLabel="Doctor portal"
      header={<div className="mt-1"><StatusBadge status={status} /></div>}
      nav={[
        { to: '/doctor', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: '/doctor/profile', label: 'Profile & verification', icon: UserRound },
        { to: '/doctor/availability', label: 'Availability', icon: Clock },
        { section: 'Practice' },
        { to: '/doctor/appointments', label: 'Appointments', icon: CalendarDays },
        { to: '/doctor/patients', label: 'Patients', icon: Users },
        { to: '/doctor/prescriptions', label: 'Prescriptions', icon: ClipboardList },
        { to: '/doctor/affiliations', label: 'Hospital affiliations', icon: Link2 },
      ]}
    />
  );
}

export function OrgPortal() {
  const { orgId } = useParams();
  const { membershipFor } = useAuth();
  const membership = membershipFor(orgId);
  const org = membership?.organization;
  const can = (p) => membership?.permissions?.includes(p);
  const base = `/org/${orgId}`;

  const nav = [{ to: base, label: 'Overview', icon: LayoutDashboard, end: true }];
  if (can('org.profile.manage')) nav.push({ to: `${base}/profile`, label: 'Profile & verification', icon: Building2 });
  if (org?.type === 'hospital') {
    if (can('hospital.departments.manage')) nav.push({ to: `${base}/services`, label: 'Departments & services', icon: Stethoscope });
    if (can('hospital.affiliations.manage')) nav.push({ to: `${base}/doctors`, label: 'Doctors', icon: Link2 });
    if (can('hospital.appointments.view')) nav.push({ to: `${base}/appointments`, label: 'Appointments', icon: CalendarDays });
  }
  if (org?.type === 'pharmacy') {
    if (can('pharmacy.inventory.view')) nav.push({ to: `${base}/inventory`, label: 'Inventory', icon: Boxes });
    if (can('pharmacy.orders.view')) nav.push({ to: `${base}/orders`, label: 'Orders', icon: Inbox });
    if (can('pharmacy.reports.view')) nav.push({ to: `${base}/reports`, label: 'Reports', icon: BarChart3 });
  }
  if (can('org.staff.manage') || can('org.audit.view')) nav.push({ section: 'Administration' });
  if (can('org.staff.manage')) nav.push({ to: `${base}/staff`, label: 'Staff', icon: Users });
  if (can('org.audit.view')) nav.push({ to: `${base}/audit`, label: 'Audit log', icon: ScrollText });

  return (
    <DashboardLayout
      portalLabel={org?.type === 'pharmacy' ? 'Pharmacy portal' : 'Hospital portal'}
      header={
        <div className="mt-1 space-y-1">
          <p className="truncate text-sm font-semibold text-slate-900">{org?.name}</p>
          <StatusBadge status={org?.verificationStatus} />
        </div>
      }
      nav={nav}
    />
  );
}

export function AdminPortal() {
  return (
    <DashboardLayout
      portalLabel="Administration"
      nav={[
        { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: '/admin/verifications', label: 'Verifications', icon: ListChecks },
        { to: '/admin/users', label: 'Users', icon: Users },
        { to: '/admin/organizations', label: 'Organizations', icon: Building2 },
        { section: 'Content' },
        { to: '/admin/medicines', label: 'Medicine database', icon: Database },
        { to: '/admin/specializations', label: 'Specialisations', icon: Stethoscope },
        { to: '/admin/content', label: 'Health information', icon: BookOpen },
        { to: '/admin/emergency-contacts', label: 'Emergency contacts', icon: Phone },
        { to: '/admin/rules', label: 'Assessment rules', icon: Activity },
        { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
        { to: '/admin/site', label: 'Site pages', icon: FileText },
        { section: 'Monitoring' },
        { to: '/admin/audit', label: 'Audit log', icon: ScrollText },
        { to: '/admin/system', label: 'System status', icon: Settings2 },
      ]}
    />
  );
}

