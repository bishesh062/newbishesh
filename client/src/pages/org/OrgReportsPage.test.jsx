import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import OrgReportsPage, { bucketize } from './OrgReportsPage.jsx';

vi.mock('./useOrganization.js', () => ({ useOrganization: () => ({ orgId: 'org1' }) }));
const summary = vi.fn();
vi.mock('../../services/pharmacy.js', async (importOriginal) => ({ ...(await importOriginal()), reportsApi: { summary: (...args) => summary(...args) } }));

/** Midnight in Nepal (UTC+5:45) of a calendar date, as the server sends range bounds. */
const npt = (date) => new Date(`${date}T00:00:00+05:45`).toISOString();

function report(overrides = {}) {
  return {
    range: { from: npt('2026-11-17'), to: npt('2026-12-17') },
    ordersByStatus: { dispensed: 7, requested: 2, cancelled: 1 },
    dispensed: { orders: 7, revenue: 1650.5, withPrescription: 3 },
    daily: [
      { date: '2026-11-20', orders: 2, revenue: 450 },
      { date: '2026-12-01', orders: 5, revenue: 1200.5 },
    ],
    topProducts: [
      { itemId: 'i1', name: 'Paracetamol 500 mg tablet (Cetamol)', unit: 'tablet', units: 40 },
      { itemId: 'i2', name: 'Oral rehydration salts sachet', unit: 'sachet', units: 12 },
    ],
    inventory: { total: 10, active: 9, outOfStock: 1, low: 2, expired: 0, expiringSoon: 1, unpriced: 0 },
    ...overrides,
  };
}

describe('bucketize', () => {
  it('fills every day of a short range, including days with nothing dispensed', () => {
    const { unit, buckets } = bucketize(report());
    expect(unit).toBe('day');
    expect(buckets).toHaveLength(30);
    expect(buckets[0]).toMatchObject({ key: '2026-11-17', orders: 0, label: '17 Nov' });
    expect(buckets.find((b) => b.key === '2026-12-01')).toMatchObject({ orders: 5, revenue: 1200.5 });
    expect(buckets.at(-1).key).toBe('2026-12-16');
  });

  it('groups 90 days into weeks from the range start and marks a short last week as partial', () => {
    const { unit, buckets } = bucketize(report({ range: { from: npt('2026-09-18'), to: npt('2026-12-17') } }));
    expect(unit).toBe('week');
    expect(buckets).toHaveLength(13);
    expect(buckets.reduce((sum, b) => sum + b.orders, 0)).toBe(7);
    expect(buckets[0].partial).toBe(false);
    expect(buckets.at(-1)).toMatchObject({ partial: true, longLabel: 'Week of 11 Dec – 16 Dec (partial week)' });
  });

  it('groups a year into calendar months, marking the cut-off first and last months', () => {
    const { unit, buckets } = bucketize(report({ range: { from: npt('2025-12-17'), to: npt('2026-12-17') } }));
    expect(unit).toBe('month');
    expect(buckets).toHaveLength(13);
    expect(buckets[0]).toMatchObject({ key: '2025-12', partial: true, longLabel: 'Dec 2025 (17 Dec – 31 Dec only)' });
    expect(buckets[1]).toMatchObject({ key: '2026-01', partial: false, longLabel: 'Jan 2026' });
    expect(buckets.at(-1)).toMatchObject({ key: '2026-12', partial: true, orders: 5 });
    expect(buckets.find((b) => b.key === '2026-11').orders).toBe(2);
  });
});

describe('OrgReportsPage', () => {
  it('shows the totals, a keyboard-navigable chart with a table view, and the ranked products', async () => {
    summary.mockResolvedValue(report());
    renderWithProviders(<OrgReportsPage />);

    expect(await screen.findByText('Orders dispensed')).toBeInTheDocument();
    expect(screen.getByText(/^Rs\.\s?1,650\.50$/)).toBeInTheDocument();
    expect(screen.getByText('43% of dispensed orders')).toBeInTheDocument();
    expect(summary).toHaveBeenCalledWith('org1', expect.objectContaining({ from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), to: expect.any(String) }));

    const chart = screen.getByRole('group', { name: 'Orders dispensed per day' });
    const columns = within(chart).getAllByRole('img');
    expect(columns).toHaveLength(30);
    // One tab stop — the highest column — and arrow keys move between columns.
    const stops = columns.filter((c) => c.getAttribute('tabindex') === '0');
    expect(stops.map((c) => c.getAttribute('aria-label'))).toEqual(['1 Dec: 5 orders']);
    stops[0].focus();
    fireEvent.keyDown(stops[0], { key: 'ArrowLeft' });
    expect(document.activeElement).toHaveAttribute('aria-label', '30 Nov: 0 orders');
    // Integer ticks only for counts.
    expect(within(chart).queryByText('2.5')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Amount' }));
    const amounts = screen.getByRole('group', { name: 'Amount recorded per day, in rupees' });
    expect(within(amounts).getByRole('img', { name: /^1 Dec: Rs\.\s?1,200\.50$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByText('Show as table'));
    const table = screen.getByRole('table', { name: /Dispensed orders and amounts per day/ });
    expect(within(table).getAllByRole('row')).toHaveLength(31);

    const products = screen.getByRole('heading', { name: 'Most dispensed products' }).closest('section');
    expect(within(products).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Paracetamol 500 mg tablet (Cetamol)40 tablet',
      'Oral rehydration salts sachet12 sachet',
    ]);
  });

  it('says plainly when nothing was dispensed instead of drawing an empty chart', async () => {
    summary.mockResolvedValue(report({ dispensed: { orders: 0, revenue: 0, withPrescription: 0 }, daily: [], topProducts: [] }));
    renderWithProviders(<OrgReportsPage />);
    expect(await screen.findByText('No orders were dispensed in this period')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /per day/ })).not.toBeInTheDocument();
  });

  it('checks a custom range before asking the server', async () => {
    summary.mockResolvedValue(report());
    renderWithProviders(<OrgReportsPage />);
    await screen.findByText('Orders dispensed');
    summary.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
    expect(screen.getByText('The start date must be on or before the end date.')).toBeInTheDocument();
    expect(summary).not.toHaveBeenCalledWith('org1', { from: '2026-12-10', to: '2026-12-01' });
  });
});
