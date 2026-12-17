import { Link, Navigate } from 'react-router';
import { Building2, HeartPulse, Pill, ShieldCheck, Stethoscope, ChevronRight, Mail } from 'lucide-react';
import { Alert, Button, EmptyState } from '../../components/ui/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';

function iconFor(portal) {
  if (portal.key === 'patient') return HeartPulse;
  if (portal.key === 'doctor') return Stethoscope;
  if (portal.key === 'admin') return ShieldCheck;
  return portal.label.includes('(pharmacy)') ? Pill : Building2;
}

export default function PortalChooserPage() {
  useDocumentTitle('Choose a portal');
  const { account } = useAuth();
  const portals = account?.portals ?? [];
  if (portals.length === 1 && !account?.pendingInvitations) return <Navigate to={portals[0].path} replace />;

  return (
    <div className="container-page max-w-2xl py-12">
      <h1 className="text-2xl font-semibold">Welcome, {account?.user?.name}</h1>
      <p className="mt-1 text-slate-600">Choose where you want to work.</p>
      {account?.pendingInvitations > 0 && (
        <Alert tone="info" className="mt-6" title="You have pending invitations" action={<Button size="sm" to="/invitations" icon={Mail}>View</Button>}>
          An organization has invited you to join its team.
        </Alert>
      )}
      {portals.length === 0 ? (
        <div className="mt-6">
          <EmptyState title="No portals yet" description="Your account is not linked to a patient profile, doctor profile or organization yet." action={<Button to="/account">Account settings</Button>} />
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {portals.map((p) => {
            const Icon = iconFor(p);
            return (
              <li key={p.key}>
                <Link to={p.path} className="flex items-center gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-600 hover:bg-brand-50">
                  <Icon className="h-6 w-6 text-brand-700" aria-hidden="true" />
                  <span className="flex-1 font-medium">{p.label}</span>
                  <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
