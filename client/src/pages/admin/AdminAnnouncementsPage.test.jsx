import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { setDisplayTimeZone } from '../../utils/format.js';
import AdminAnnouncementsPage from './AdminAnnouncementsPage.jsx';
import { AnnouncementBanner } from '../../components/common/AnnouncementBanner.jsx';

const admin = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), publish: vi.fn(), archive: vi.fn(), remove: vi.fn() }));
const publicApi = vi.hoisted(() => ({ active: vi.fn() }));
vi.mock('../../services/announcements.js', async (importOriginal) => ({ ...(await importOriginal()), announcementsAdminApi: admin, announcementsApi: publicApi }));
vi.mock('../../hooks/useMeta.js', () => ({
  useMeta: () => ({
    data: {
      announcementAudiences: [
        { key: 'everyone', label: 'Everyone, including visitors who are not signed in' },
        { key: 'patients', label: 'Patients' },
      ],
      announcementSeverities: [
        { key: 'info', label: 'Information' },
        { key: 'maintenance', label: 'Planned maintenance' },
      ],
    },
  }),
}));

const HOUR = 3_600_000;
const base = {
  id: 'n1',
  title: 'Synthetic maintenance notice',
  body: 'Test announcement text.',
  severity: 'maintenance',
  severityLabel: 'Planned maintenance',
  audience: 'patients',
  audienceLabel: 'Patients',
  status: 'draft',
  startsAt: null,
  endsAt: null,
  publishedAt: null,
  notifyUsers: false,
  fanout: { status: 'not_requested', recipients: 0, completedAt: null },
};
const listOf = (items) => ({ items, meta: { page: 1, limit: 20, total: items.length, totalPages: 1 } });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setDisplayTimeZone('Asia/Kathmandu');
  admin.list.mockResolvedValue(listOf([]));
});

describe('AdminAnnouncementsPage', () => {
  it('saves a draft with times read in the account time zone', async () => {
    admin.create.mockResolvedValue(base);
    renderWithProviders(<AdminAnnouncementsPage />);
    expect(await screen.findByText('No announcements yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New announcement' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Title/), { target: { value: 'Synthetic maintenance notice' } });
    fireEvent.change(within(dialog).getByLabelText(/^Message/), { target: { value: 'Test announcement text.' } });
    fireEvent.change(within(dialog).getByLabelText(/^Audience/), { target: { value: 'patients' } });
    fireEvent.change(within(dialog).getByLabelText(/^Show from/), { target: { value: '2027-01-01T01:45' } });
    fireEvent.change(within(dialog).getByLabelText(/^Show until/), { target: { value: '2027-01-01T01:00' } });
    expect(within(dialog).getByText(/Times are in Asia\/Kathmandu/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    expect(await within(dialog).findByText('The end must be after the start.')).toBeInTheDocument();
    expect(admin.create).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/^Show until/), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(admin.create).toHaveBeenCalledWith({
        title: 'Synthetic maintenance notice',
        body: 'Test announcement text.',
        audience: 'patients',
        severity: 'info',
        startsAt: '2026-12-31T20:00:00.000Z',
        endsAt: null,
      }),
    );
  });

  it('publishes a draft, sending it as a notification only when asked', async () => {
    admin.list.mockResolvedValue(listOf([base]));
    admin.publish.mockResolvedValue({ ...base, status: 'published' });
    renderWithProviders(<AdminAnnouncementsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Publish Synthetic maintenance notice' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Now, when you publish')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText('Also send it as a notification'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(admin.publish).toHaveBeenCalledWith('n1', { notifyUsers: true }));
  });

  it('shows whether a published announcement is showing and what happened to its notification', async () => {
    admin.list.mockResolvedValue(
      listOf([
        { ...base, id: 'n2', status: 'published', startsAt: new Date(Date.now() - HOUR).toISOString(), fanout: { status: 'done', recipients: 3, completedAt: new Date().toISOString() } },
        { ...base, id: 'n3', title: 'Later notice', status: 'published', startsAt: new Date(Date.now() + HOUR).toISOString(), fanout: { status: 'queued', recipients: 0, completedAt: null } },
      ]),
    );
    renderWithProviders(<AdminAnnouncementsPage />);
    expect(await screen.findByText('Showing now')).toBeInTheDocument();
    expect(screen.getByText('Sent as a notification to 3 people.')).toBeInTheDocument();
    expect(screen.getByText('Scheduled')).toBeInTheDocument();
    expect(screen.getByText(/Notification queued/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Archive / })).toHaveLength(2); // row actions, not the "Archived" filter
  });
});

describe('AnnouncementBanner', () => {
  it('shows active announcements and remembers the ones dismissed on this device', async () => {
    publicApi.active.mockResolvedValue([{ id: 'n1', title: 'Synthetic maintenance notice', body: 'Test announcement text.', severity: 'maintenance', severityLabel: 'Planned maintenance', startsAt: null, endsAt: null }]);
    const first = renderWithProviders(<AnnouncementBanner />);
    const region = await screen.findByRole('region', { name: 'Announcements' });
    expect(within(region).getByText('Synthetic maintenance notice')).toBeInTheDocument();
    expect(within(region).getAllByText(/Planned maintenance/).length).toBeGreaterThan(0);

    fireEvent.click(within(region).getByRole('button', { name: 'Dismiss announcement: Synthetic maintenance notice' }));
    expect(screen.queryByRole('region', { name: 'Announcements' })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('announcements:dismissed'))).toEqual(['n1']);

    first.unmount();
    renderWithProviders(<AnnouncementBanner />);
    await waitFor(() => expect(publicApi.active).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('region', { name: 'Announcements' })).not.toBeInTheDocument();
  });

  it('shows nothing when announcements cannot be loaded', async () => {
    publicApi.active.mockRejectedValue(new Error('offline'));
    const { container } = renderWithProviders(<AnnouncementBanner />);
    await waitFor(() => expect(publicApi.active).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
