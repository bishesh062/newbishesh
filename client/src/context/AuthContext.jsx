/**
 * Session state for the whole app: who is signed in, their portals and memberships.
 * On first load it tries a silent refresh (using the httpOnly cookie) to restore the session.
 */
import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, refreshSession, setAccessToken, setSessionListener, unwrap } from '../services/api.js';
import { setDisplayTimeZone } from '../utils/format.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState({ status: 'loading', account: null });

  const applyAccount = useCallback((account) => {
    setDisplayTimeZone(account?.user?.timezone);
    setState({ status: account ? 'authenticated' : 'anonymous', account: account ?? null });
  }, []);

  useEffect(() => {
    setSessionListener({
      onRefreshed: (data) => applyAccount(stripToken(data)),
      onExpired: () => {
        queryClient.clear();
        applyAccount(null);
      },
    });
    refreshSession().catch(() => applyAccount(null));
  }, [applyAccount, queryClient]);

  const login = useCallback(
    async (credentials) => {
      const data = unwrap(await api.post('/auth/login', credentials));
      setAccessToken(data.accessToken);
      queryClient.clear();
      applyAccount(stripToken(data));
      return stripToken(data);
    },
    [applyAccount, queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      queryClient.clear();
      applyAccount(null);
    }
  }, [applyAccount, queryClient]);

  /** Re-reads /api/me (e.g. after accepting an invitation or verifying email). */
  const reloadAccount = useCallback(async () => {
    const data = unwrap(await api.get('/me'));
    applyAccount(data);
    return data;
  }, [applyAccount]);

  const value = useMemo(
    () => ({
      status: state.status,
      account: state.account,
      user: state.account?.user ?? null,
      isAuthenticated: state.status === 'authenticated',
      hasRole: (role) => Boolean(state.account?.user?.roles?.includes(role)),
      membershipFor: (orgId) => state.account?.memberships?.find((m) => m.organization.id === orgId) ?? null,
      login,
      logout,
      reloadAccount,
    }),
    [state, login, logout, reloadAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function stripToken(data) {
  if (!data) return null;
  const { accessToken: _ignored, ...rest } = data;
  return rest;
}
