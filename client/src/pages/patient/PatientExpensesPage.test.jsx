import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/utils.jsx';
import PatientExpensesPage from './PatientExpensesPage.jsx';
import PatientOrderDetailPage from './PatientOrderDetailPage.jsx';
import { monthBuckets } from './ExpenseInsights.jsx';

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), report: vi.fn(), saveBudgets: vi.fn(), uploadReceipt: vi.fn(), removeReceipt: vi.fn() }));
vi.mock('../../services/expenses.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, expensesApi: { ...api, exportPath: real.expensesApi.exportPath } };
});
const openPrivateFile = vi.hoisted(() => vi.fn());
vi.mock('../../services/organizations.js', async (importOriginal) => ({ ...(await importOriginal()), openPrivateFile }));
const CATEGORIES = [
  { key: 'medicines', label: 'Medicines' },
  { key: 'consultation', label: 'Doctor consultations' },
  { key: 'laboratory', label: 'Laboratory tests' },
];
vi.mock('../../hooks/useMeta.js', () => ({ useMeta: () => ({ data: { expenseCategories: CATEGORIES } }) }));
const care = vi.hoisted(() => ({ appointments: vi.fn(), prescriptions: vi.fn() }));
vi.mock('../../services/care.js', async (importOriginal) => ({
  ...(await importOriginal()),
  appointmentsApi: { mine: care.appointments },
  prescriptionsApi: { mine: care.prescriptions },
}));
const orders = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../services/pharmacy.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, ordersApi: { ...real.ordersApi, get: orders.get } };
});

const verified = { auth: { isAuthenticated: true, user: { id: 'u1', name: 'Synthetic Patient', emailVerified: true } } };
const page = (items, extra = {}) => ({ items, meta: { page: 1, limit: 20, total: items.length, totalPages: 1, totalAmount: items.reduce((s, e) => s + e.amount, 0), currency: 'NPR', ...extra } });

const monthly = (values) => values.map((total, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, total, count: total ? 1 : 0 }));
function report(overrides = {}) {
  return {
    currency: 'NPR',
    year: 2026,
    today: '2026-12-16',
    totals: { allTime: 5200, allTimeCount: 6, year: 4200, yearCount: 5, monthlyAverage: 350, thisMonth: 1200, thisMonthLabel: 'December 2026', thisYear: 4200 },
    monthly: monthly([0, 0, 500, 0, 0, 0, 0, 0, 0, 0, 2500, 1200]),
    byCategory: [
      { category: 'consultation', label: 'Doctor consultations', total: 2500, count: 2 },
      { category: 'medicines', label: 'Medicines', total: 1700, count: 3 },
      { category: 'laboratory', label: 'Laboratory tests', total: 0, count: 0 },
    ],
    groups: { medicines: 1700, consultations: 2500, hospital: 0 },
    years: [{ year: 2026, total: 4200, count: 5 }, { year: 2025, total: 1000, count: 1 }],
    budgets: [
      { id: 'b1', category: null, categoryLabel: 'All healthcare spending', period: 'monthly', periodKey: '2026-12', periodLabel: 'December 2026', limit: 1000, spent: 1200, remaining: 0, percent: 120, status: 'over' },
      { id: 'b2', category: 'medicines', categoryLabel: 'Medicines', period: 'yearly', periodKey: '2026', periodLabel: '2026', limit: 2000, spent: 1700, remaining: 300, percent: 85, status: 'near' },
    ],
    ...overrides,
  };
}
const expense = {
  id: 'e1',
  category: 'consultation',
  categoryLabel: 'Doctor consultations',
  amount: 1200,
  currency: 'NPR',
  date: '2026-12-02',
  description: 'Follow-up visit',
  providerName: 'Synthetic Clinic',
  appointment: null,
  prescription: null,
  pharmacyOrder: null,
  medicine: null,
  receipt: { id: 'f1', url: '/api/files/f1', originalName: 'bill.pdf' },
  source: 'manual',
  pharmacyRecordedAmount: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.report.mockResolvedValue(report());
  api.list.mockResolvedValue(page([expense]));
  api.create.mockImplementation(async (body) => ({ ...expense, ...body, id: 'e2' }));
  api.remove.mockResolvedValue({});
  care.appointments.mockResolvedValue({ items: [], meta: {} });
  care.prescriptions.mockResolvedValue({ items: [], meta: {} });
});

describe('monthBuckets', () => {
  it('shows only months that have started, and marks the current one as "so far"', () => {
    const buckets = monthBuckets(report({ today: '2026-03-10' }));
    expect(buckets.map((b) => b.label)).toEqual(['Jan', 'Feb', 'Mar']);
    expect(buckets[2].longLabel).toBe('March 2026 (so far)');
    expect(monthBuckets(report({ year: 2025, today: '2026-03-10', monthly: monthly(Array(12).fill(0)).map((m) => ({ ...m, month: m.month.replace('2026', '2025') })) }))).toHaveLength(12);
  });
});

describe('PatientExpensesPage', () => {
  it('shows totals, the monthly trend, categories and budgets with their status in words', async () => {
    renderWithProviders(<PatientExpensesPage />, verified);
    expect(await screen.findByText('This month (December 2026)')).toBeInTheDocument();
    expect(screen.getByText(/^Rs\.\s?5,200(\.00)?$/)).toBeInTheDocument(); // all time

    const chart = screen.getByRole('group', { name: 'Healthcare spending per month in 2026, in rupees' });
    expect(within(chart).getAllByRole('img')).toHaveLength(12);
    expect(within(chart).getByRole('img', { name: /^December 2026 \(so far\): Rs\.\s?1,200/ })).toBeInTheDocument();

    const where = screen.getByRole('heading', { name: 'Where the money went in 2026' }).closest('section');
    const ranked = within(where).getAllByRole('listitem').map((li) => li.textContent);
    expect(ranked).toHaveLength(2); // categories with nothing spent are left out
    expect(ranked[0]).toMatch(/^Doctor consultations.*2,500.*60%$/);

    const budgets = screen.getByRole('heading', { name: 'Budgets' }).closest('section');
    expect(within(budgets).getByText('Over budget')).toBeInTheDocument();
    expect(within(budgets).getByText('Close to the limit')).toBeInTheDocument();
    expect(within(budgets).getByRole('meter', { name: 'All healthcare spending, December 2026' })).toHaveAttribute('aria-valuetext', '120% of the limit used');

    // Another year from the totals table.
    fireEvent.click(screen.getByRole('button', { name: '2025' }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith({ year: 2025 }));
  });

  it('adds an expense after checking the amount and date', async () => {
    renderWithProviders(<PatientExpensesPage />, verified);
    fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Category/), { target: { value: 'laboratory' } });
    fireEvent.change(within(dialog).getByLabelText(/^Amount/), { target: { value: '10.555' } });
    fireEvent.change(within(dialog).getByLabelText(/^Date/), { target: { value: '2999-01-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }));
    expect(await within(dialog).findByText('Use at most 2 decimal places')).toBeInTheDocument();
    expect(within(dialog).getByText('The date cannot be in the future')).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/^Amount/), { target: { value: '1250.5' } });
    fireEvent.change(within(dialog).getByLabelText(/^Date/), { target: { value: '2026-12-10' } });
    fireEvent.change(within(dialog).getByLabelText(/^Paid to/), { target: { value: 'Synthetic Lab' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0][0]).toEqual({ category: 'laboratory', amount: 1250.5, date: '2026-12-10', description: '', providerName: 'Synthetic Lab', appointmentId: null, prescriptionId: null, medicineId: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the server’s answer on the right field, and saves once it is fixed', async () => {
    care.appointments.mockImplementation(async ({ scope }) => ({ items: scope === 'past' ? [{ id: 'a1', referenceCode: 'APT-1', startAt: '2026-12-01T04:00:00Z', doctor: { displayName: 'Dr. Synthetic' } }] : [], meta: {} }));
    const rejection = { response: { status: 400, data: { error: { code: 'VALIDATION_ERROR', message: 'Some fields are missing or invalid', details: [{ path: 'appointmentId', message: 'Choose one of your own appointments' }] } } } };
    api.create.mockRejectedValueOnce(rejection);
    renderWithProviders(<PatientExpensesPage />, verified);
    fireEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Category/), { target: { value: 'consultation' } });
    fireEvent.change(within(dialog).getByLabelText(/^Amount/), { target: { value: '800' } });
    const appointment = within(dialog).getByLabelText(/^Appointment/);
    await within(appointment).findByRole('option', { name: /APT-1/ });
    fireEvent.change(appointment, { target: { value: 'a1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }));
    expect(await within(dialog).findByText('Choose one of your own appointments')).toBeInTheDocument();

    fireEvent.change(appointment, { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add expense' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
    expect(api.create.mock.calls[1][0]).toMatchObject({ appointmentId: null, amount: 800 });
  });

  it('exports the filtered expenses and deletes after confirmation', async () => {
    renderWithProviders(<PatientExpensesPage />, verified);
    const row = (await screen.findByText('Follow-up visit', { exact: false })).closest('tr');
    expect(within(row).getByText(/^Rs\.\s?1,200/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: 'consultation' } });
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
    await waitFor(() => expect(openPrivateFile).toHaveBeenCalledTimes(1));
    expect(openPrivateFile.mock.calls[0][0]).toBe('/api/expenses/export?format=csv&category=consultation');
    expect(openPrivateFile.mock.calls[0][1]).toMatch(/^healthcare-expenses-\d{4}-\d{2}-\d{2}\.csv$/);

    fireEvent.click(within(row).getByRole('button', { name: 'Delete Doctor consultations on 2 Dec 2026' }));
    const confirm = await screen.findByRole('dialog');
    expect(within(confirm).getByText(/Its receipt is deleted too/)).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('e1'));
  });

  it('lets an unverified account look but not change anything', async () => {
    renderWithProviders(<PatientExpensesPage />, { auth: { isAuthenticated: true, user: { id: 'u1', emailVerified: false } } });
    expect(await screen.findByText('Verify your email address to add, change or delete expenses.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add expense' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete / })).not.toBeInTheDocument();
  });
});

describe('Adding a pharmacy order to expenses', () => {
  const order = {
    id: 'o1',
    referenceCode: 'ORD-1',
    status: 'dispensed',
    createdAt: '2026-12-01T05:00:00Z',
    dispensedAt: '2026-12-02T05:00:00Z',
    amountPaid: 400,
    total: 410,
    subtotal: 410,
    deliveryFee: 0,
    fulfilment: 'pickup',
    pharmacy: { name: 'Synthetic Pharmacy', address: {}, phone: null, location: null },
    lines: [],
    unavailable: [],
    requestedItems: [],
    history: [],
  };
  const renderOrder = () =>
    renderWithProviders(
      <Routes>
        <Route path="/patient/orders/:id" element={<PatientOrderDetailPage />} />
      </Routes>,
      { route: '/patient/orders/o1', ...verified },
    );

  it('adds a dispensed order once, using the amount the pharmacy recorded', async () => {
    orders.get.mockResolvedValue(order);
    api.list.mockResolvedValueOnce(page([]));
    renderOrder();
    expect(await screen.findByText(/what the pharmacy recorded at hand-over \(Rs\.\s?400/)).toBeInTheDocument();
    api.list.mockResolvedValue(page([{ ...expense, amount: 400, date: '2026-12-02', source: 'pharmacy_order' }]));
    fireEvent.click(screen.getByRole('button', { name: 'Add to my expenses' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ pharmacyOrderId: 'o1' }));
    expect(await screen.findByText(/In your expenses:/)).toBeInTheDocument();
    expect(api.list).toHaveBeenCalledWith({ pharmacyOrder: 'o1', limit: 1 });
  });
});
