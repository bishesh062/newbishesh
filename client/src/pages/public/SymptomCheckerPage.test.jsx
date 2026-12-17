import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/utils.jsx';
import { api } from '../../services/api.js';
import SymptomCheckerPage from './SymptomCheckerPage.jsx';

describe('Symptom checker — emergency first', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows emergency guidance immediately when a danger sign is ticked, without any network request', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(() => new Promise(() => {})); // network never answers
    const post = vi.spyOn(api, 'post').mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderWithProviders(<SymptomCheckerPage />);

    await user.click(screen.getByLabelText(/chest pain, pressure or tightness/i));
    await user.click(screen.getByRole('button', { name: /get emergency guidance/i }));

    expect(screen.getByRole('heading', { name: /get emergency help now/i })).toBeInTheDocument();
    expect(screen.getByText(/stop all activity and sit down/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /emergency contacts & nearest hospitals/i })).toHaveAttribute('href', '/emergency');
    expect(post).not.toHaveBeenCalled();
    // The only request allowed is the background catalogue prefetch; guidance did not wait for it.
    for (const call of get.mock.calls) expect(call[0]).toBe('/symptoms/catalog');
  });

  it('continues to the questions when no danger sign applies', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: { symptoms: [], redFlags: [], version: 'x', clinicallyReviewed: false, disclaimer: '' } } });
    const user = userEvent.setup();
    renderWithProviders(<SymptomCheckerPage />);
    await user.click(screen.getByRole('button', { name: /none of these — continue/i }));
    expect(screen.getByText(/about the person who is unwell/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    expect(screen.getByText(/enter an age/i)).toBeInTheDocument();
  });

  it('says so when a check could not be saved because the session has ended', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: { symptoms: [{ id: 'cough', label: 'Cough' }], redFlags: [], version: 'x', clinicallyReviewed: false, disclaimer: '' } } });
    // The server still answers when the session has lapsed, but runs the check anonymously.
    const result = {
      level: 'self_care', label: 'Self-care', headline: 'You can probably look after this at home', advice: ['Rest and drink fluids.'],
      reasons: [{ ruleId: 'r1', text: 'Synthetic reason' }], matchedSymptoms: [{ id: 'cough', label: 'Cough', source: 'selected' }], negatedSymptoms: [],
      redFlags: [], firstAid: [], selfCare: [], suggestedSpecializations: [], watchFor: [], disclaimer: 'Not a diagnosis.',
      ruleSet: { version: 'x', status: 'draft', clinicallyReviewed: false }, assessmentId: null,
    };
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { data: result } });
    const user = userEvent.setup();
    renderWithProviders(<SymptomCheckerPage />, { auth: { user: { id: 'u1', name: 'Synthetic Patient', roles: ['patient'] }, hasRole: (r) => r === 'patient', isAuthenticated: true } });

    await user.click(screen.getByRole('button', { name: /none of these — continue/i }));
    await user.type(screen.getByLabelText(/age \(years\)/i), '30');
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    await user.click(await screen.findByLabelText('Cough'));
    await user.click(screen.getByRole('button', { name: /^continue$/i }));
    await user.selectOptions(screen.getByLabelText(/how long have you had/i), '1');
    await user.click(screen.getByText('Mild'));
    expect(screen.getByLabelText(/save this check to my health history/i)).toBeChecked();
    await user.click(screen.getByRole('button', { name: /see guidance/i }));

    expect(post).toHaveBeenCalledWith('/symptoms/assess', expect.objectContaining({ symptoms: ['cough'], save: true }));
    expect(await screen.findByText(/not saved to your history because your session has ended/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /saved to your history/i })).not.toBeInTheDocument();
  });
});
