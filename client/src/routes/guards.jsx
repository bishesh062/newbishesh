/**
 * Route guards improve the experience (redirecting to sign-in, hiding portals the user cannot
 * use). They are NOT security: the API enforces every permission on the server.
 */
import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { ShieldX } from 'lucide-react';
import { LoadingBlock, EmptyState, Button } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.js';

export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <LoadingBlock label="Checking your session…" />;
  if (status !== 'authenticated') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return <Outlet />;
}

export function NoAccess({ message = 'Your account does not have access to this area.' }) {
  return (
    <div className="container-page py-16">
      <EmptyState icon={ShieldX} title="No access" description={message} action={<Button to="/portals">Go to my portals</Button>} />
    </div>
  );
}

export function RequireRole({ role, profile }) {
  const { hasRole, account } = useAuth();
  if (!hasRole(role)) return <NoAccess />;
  if (profile && !account?.profiles?.[profile]) return <NoAccess message="This portal needs a profile that your account does not have yet." />;
  return <Outlet />;
}

export function RequireOrgMember() {
  const { orgId } = useParams();
  const { membershipFor } = useAuth();
  if (!membershipFor(orgId)) return <NoAccess message="You are not a member of this organization." />;
  return <Outlet />;
}

/** Sends signed-in users away from sign-in/registration pages. */
export function RedirectIfAuthenticated({ children }) {
  const { status, account } = useAuth();
  if (status === 'loading') return <LoadingBlock />;
  if (status === 'authenticated') {
    const target = account?.portals?.length === 1 ? account.portals[0].path : '/portals';
    return <Navigate to={target} replace />;
  }
  return children;
}
