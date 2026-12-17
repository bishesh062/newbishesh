import { describe, expect, it, vi, afterEach } from 'vitest';
import { lazy } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { PageBoundary } from './PageBoundary.jsx';

function Broken() {
  throw new Error('Synthetic render failure');
}

function renderAt(route, element) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <header>
        <a href="/emergency">Emergency</a>
        <Link to="/fine">Fine page</Link>
      </header>
      <PageBoundary>
        <Routes>
          <Route path="/broken" element={element} />
          <Route path="/fine" element={<p>A working page</p>} />
        </Routes>
      </PageBoundary>
    </MemoryRouter>,
  );
}

describe('PageBoundary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the header and offers recovery and emergency help when a page crashes, then clears on navigation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    renderAt('/broken', <Broken />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong on this page');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /emergency help and nearest hospitals/i })).toHaveAttribute('href', '/emergency');
    expect(screen.getByRole('link', { name: 'Emergency' })).toBeInTheDocument(); // header still there

    await user.click(screen.getByRole('link', { name: 'Fine page' }));
    expect(screen.getByText('A working page')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says the page could not be loaded when its code download fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const NeverLoads = lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/Page.js')));
    renderAt('/broken', <NeverLoads />);
    expect(await screen.findByRole('heading', { name: 'This page could not be loaded' })).toBeInTheDocument();
    expect(screen.getByText(/check your internet connection/i)).toBeInTheDocument();
  });
});
