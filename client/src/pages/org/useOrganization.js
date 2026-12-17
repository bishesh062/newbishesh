import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { orgApi } from '../../services/organizations.js';
import { useAuth } from '../../hooks/useAuth.js';

export function useOrganization() {
  const { orgId } = useParams();
  const { membershipFor } = useAuth();
  const membership = membershipFor(orgId);
  const query = useQuery({ queryKey: ['organization', orgId], queryFn: () => orgApi.get(orgId) });
  const can = (permission) => Boolean(membership?.permissions?.includes(permission));
  return { orgId, membership, can, ...query };
}
