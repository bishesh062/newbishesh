/** Renders a component with the providers pages expect (router, React Query, auth). */
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../context/AuthContext.jsx';

export function renderWithProviders(ui, { route = '/', auth = {} } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const authValue = {
    status: 'anonymous',
    account: null,
    user: null,
    isAuthenticated: false,
    hasRole: () => false,
    membershipFor: () => null,
    login: async () => {},
    verifyMfa: async () => {},
    startSession: (data) => data,
    logout: async () => {},
    reloadAccount: async () => {},
    ...auth,
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}
