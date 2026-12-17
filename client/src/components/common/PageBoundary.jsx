/**
 * Wraps the page area of a layout: shows a spinner while a page's code downloads, and a recovery
 * message if the page fails to load or crashes. The header (with its Emergency button) stays on
 * screen either way, and the message always links to emergency help. Moving to another page clears
 * the error.
 */
import { Component, Suspense } from 'react';
import { useLocation } from 'react-router';
import { AlertTriangle } from 'lucide-react';
import { Button, LoadingBlock } from '../ui/index.js';

const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|Loading chunk|Failed to fetch/i;

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Page error', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <PageError notLoaded={CHUNK_ERROR.test(String(this.state.error?.message ?? ''))} />;
  }
}

export function PageError({ notLoaded = false }) {
  return (
    <div role="alert" className="mx-auto max-w-xl py-12 text-center">
      <AlertTriangle className="mx-auto h-10 w-10 text-amber-600" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-semibold text-slate-900">{notLoaded ? 'This page could not be loaded' : 'Something went wrong on this page'}</h1>
      <p className="mt-2 text-slate-600">
        {notLoaded ? 'Check your internet connection, then try again.' : 'Please try again. If it keeps happening, let us know through the contact page.'}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button onClick={() => window.location.reload()}>Try again</Button>
        <Button variant="secondary" href="/">Go to the home page</Button>
      </div>
      <p className="mt-8 text-sm text-slate-700">
        In an emergency, open{' '}
        <a href="/emergency" className="font-semibold text-red-700 underline">
          emergency help and nearest hospitals
        </a>
        .
      </p>
    </div>
  );
}

export function PageBoundary({ children }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<LoadingBlock />}>{children}</Suspense>
    </ErrorBoundary>
  );
}
