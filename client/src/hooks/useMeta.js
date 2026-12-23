import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../services/api.js';

/** Reference data from the API: provinces/districts, specialisations, roles, feature flags. */
export function useMeta() {
  return useQuery({ queryKey: ['meta'], queryFn: async () => unwrap(await api.get('/meta')), staleTime: 5 * 60_000 }); // includes lists administrators can change
}
