import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import AdminSystemPage from './AdminSystemPage.jsx';

const system = vi.hoisted(() => ({ status: vi.fn(), testEmail: vi.fn(), job: vi.fn(), retryJob: vi.fn() }));
vi.mock('../../services/announcements.js', async (importOriginal) => ({ ...(await importOriginal()), systemApi: system }));

const now = new Date().toISOString();
function status(overrides = {}) {
  return {
    overall: 'down',
    checkedAt: now,
    attention: [
      { level: 'warning', area: 'Email', message: 'Email is not delivered.' },
      { level: 'info', area: 'Browser push', message: 'Browser push is not configured.' },
      { level: 'critical', area: 'Background jobs', message: 'No background worker has reported in the last 2 minutes.' },
    ],
    app: { name: 'Test app', version: '0.1.0', environment: 'development', node: 'v26.0.0', uptimeSeconds: 7500, timezone: 'Asia/Kathmandu' },
    database: { connected: true, latencyMs: 3 },
    jobs: {
      runsInApiProcess: false,
      workers: [],
      counts: { queued: 4, running: 0, failed: 1, completed: 10, cancelled: 0 },
      dueNow: 2,
      oldestDueSeconds: 400,
      failedLast24h: 1,
      completedLast24h: 10,
      byType: [{ type: 'email.send', queued: 2, running: 0, failed: 1 }],
      recentFailures: [{ id: 'j9', type: 'email.send', status: 'failed', attempts: 5, maxAttempts: 5, error: 'Connection refused for [email]', runAt: now, createdAt: now, updatedAt: now, completedAt: null }],
    },
    notifications: {
      email: { provider: 'console', live: false, queued: 0, sent: 3, failed: 0, skipped: 1 },
      push: { configured: false, subscriptions: 0, queued: 0, sent: 0, failed: 0, skipped: 0 },
    },
    maps: { name: 'none', label: null, attribution: null, canPlotOnMap: false, status: 'disabled', enabled: false },
    security: { rateLimiting: true, secureCookies: false, sameSite: 'lax', ephemeralJwtSecret: false },
    content: { verifiedEmergencyContacts: 0, publishedHealthArticles: 0, publishedMedicines: 5, symptomRulesReviewed: false },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  system.status.mockResolvedValue(status());
});

describe('AdminSystemPage', () => {
  it('lists problems most serious first, each with a word for its level', async () => {
    renderWithProviders(<AdminSystemPage />);
    expect(await screen.findByText('Something important is not working')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem').filter((li) => /^(Critical|Warning|Note),/.test(li.textContent));
    expect(items.map((li) => li.textContent.split(':')[0])).toEqual(['Critical, Background jobs', 'Warning, Email', 'Note, Browser push']);
    expect(screen.getByText('No worker has reported in the last 2 minutes.')).toBeInTheDocument();
    expect(screen.getByText(/npm run worker -w server/)).toBeInTheDocument();
    expect(screen.getByText('Running for').nextSibling).toHaveTextContent('2 h 5 min');
  });

  it('says plainly that a test email was not delivered when no real provider is set up', async () => {
    system.testEmail.mockResolvedValue({ jobId: 'j1', provider: 'console', live: false });
    system.job.mockResolvedValue({ id: 'j1', type: 'email.send', status: 'completed', attempts: 1, maxAttempts: 5, error: null });
    renderWithProviders(<AdminSystemPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send test email' }));
    expect(await screen.findByText('Processed, but not delivered')).toBeInTheDocument();
    expect(screen.getByText(/the message was printed to the server log/)).toBeInTheDocument();
    expect(system.job).toHaveBeenCalledWith('j1');
  });

  it('only claims the mail server accepted a test email, not that it arrived', async () => {
    system.status.mockResolvedValue(status({ notifications: { ...status().notifications, email: { provider: 'smtp', live: true, queued: 0, sent: 0, failed: 0, skipped: 0 } } }));
    system.testEmail.mockResolvedValue({ jobId: 'j2', provider: 'smtp', live: true });
    system.job.mockResolvedValue({ id: 'j2', type: 'email.send', status: 'completed', attempts: 1, maxAttempts: 5, error: null });
    renderWithProviders(<AdminSystemPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send test email' }));
    expect(await screen.findByText('Accepted by the mail server')).toBeInTheDocument();
    expect(screen.getByText(/This does not confirm it arrived/)).toBeInTheDocument();
  });

  it('retries a failed job', async () => {
    system.retryJob.mockResolvedValue({ id: 'j9', status: 'queued' });
    renderWithProviders(<AdminSystemPage />);
    const failure = (await screen.findByText('Connection refused for [email]')).closest('li');
    fireEvent.click(within(failure).getByRole('button', { name: 'Retry email.send job' }));
    await waitFor(() => expect(system.retryJob).toHaveBeenCalledWith('j9'));
    await waitFor(() => expect(system.status).toHaveBeenCalledTimes(2));
  });
});
