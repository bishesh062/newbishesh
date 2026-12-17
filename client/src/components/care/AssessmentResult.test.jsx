import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils.jsx';
import { AssessmentResult } from './AssessmentResult.jsx';

const base = {
  matchedSymptoms: [{ id: 'cough', label: 'Cough', source: 'selected' }],
  negatedSymptoms: [],
  redFlags: [],
  reasons: [{ ruleId: 'cold_symptoms', text: 'Cold-like symptoms often get better on their own.' }],
  firstAid: [],
  selfCare: ['Rest and drink warm fluids.'],
  watchFor: ['Difficulty breathing, or chest pain'],
  suggestedSpecializations: ['General Practice'],
  disclaimer: 'This tool gives general guidance. It is not a diagnosis.',
};

describe('AssessmentResult', () => {
  it('labels unreviewed rules as a draft and links to matching doctors', () => {
    renderWithProviders(<AssessmentResult result={{ ...base, level: 'self_care', headline: 'Self-care may be enough for now', advice: ['Look after yourself at home.'], ruleSet: { version: 'v1', status: 'draft', clinicallyReviewed: false } }} />);
    expect(screen.getByText(/draft guidance — not yet reviewed by a clinician/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /find general practice doctors/i })).toHaveAttribute('href', '/doctors?specialization=General%20Practice');
    expect(screen.getByText(/not a diagnosis/i)).toBeInTheDocument();
  });

  it('shows danger signs the person said they do not have, in their own words', () => {
    renderWithProviders(<AssessmentResult result={{ ...base, level: 'self_care', headline: 'Self-care may be enough for now', advice: [], negatedDangerSigns: [{ id: 'chest_pain', question: 'Chest pain?', matched: 'chest pain' }], ruleSet: { version: 'v1', clinicallyReviewed: true } }} />);
    expect(screen.getByText(/danger signs you said you do not have/i).parentElement).toHaveTextContent('“chest pain”. If any of them is happening, get emergency help now.');
  });

  it('renders emergency results as an alert with the emergency link', () => {
    renderWithProviders(<AssessmentResult result={{ ...base, level: 'emergency', headline: 'Get emergency help now', advice: [], reasons: [{ ruleId: 'infant_fever', text: 'Any fever in a baby under 3 months old needs to be checked urgently in hospital.' }], ruleSet: { version: 'v1', clinicallyReviewed: true } }} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/get emergency help now/i);
    expect(screen.getByText(/baby under 3 months/i)).toBeInTheDocument();
    expect(screen.queryByText(/draft guidance/i)).not.toBeInTheDocument();
  });
});
