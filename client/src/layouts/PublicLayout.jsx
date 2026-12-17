import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router';
import { Menu, X } from 'lucide-react';
import clsx from 'clsx';
import { Logo } from '../components/common/Logo.jsx';
import { EmergencyButton } from '../components/common/EmergencyButton.jsx';
import { AnnouncementBanner } from '../components/common/AnnouncementBanner.jsx';
import { PageBoundary } from '../components/common/PageBoundary.jsx';
import { Button } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.js';
import { APP_NAME } from '../utils/config.js';

const NAV = [
  { to: '/symptom-checker', label: 'Symptom checker' },
  { to: '/doctors', label: 'Doctors' },
  { to: '/hospitals', label: 'Hospitals' },
  { to: '/pharmacies', label: 'Pharmacies' },
  { to: '/medicines', label: 'Medicines' },
  { to: '/health', label: 'Health info' },
];

export function PublicLayout() {
  const [open, setOpen] = useState(false);
  const { isAuthenticated, account } = useAuth();
  const homePortal = account?.portals?.length === 1 ? account.portals[0].path : '/portals';

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <Logo />
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  clsx('rounded-md px-3 py-2 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-100')
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <EmergencyButton compact className="hidden sm:inline-flex" />
            <div className="hidden items-center gap-2 md:flex">
              {/* Keys: when sign-in resolves, "Sign in" is replaced, not restyled into "My dashboard". */}
              {isAuthenticated ? (
                <Button key="dashboard" to={homePortal} size="sm">My dashboard</Button>
              ) : (
                <>
                  <Button key="sign-in" to="/login" variant="ghost" size="sm">Sign in</Button>
                  <Button key="register" to="/register" size="sm">Create account</Button>
                </>
              )}
            </div>
            <button
              type="button"
              className="rounded-md p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-expanded={open}
              aria-controls="mobile-nav"
              aria-label={open ? 'Close menu' : 'Open menu'}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
        {open && (
          <nav id="mobile-nav" className="border-t border-slate-200 bg-white lg:hidden" aria-label="Mobile">
            <div className="container-page flex flex-col gap-1 py-3">
              <EmergencyButton className="mb-2 justify-center sm:hidden" />
              {NAV.map((item) => (
                <NavLink key={item.to} to={item.to} onClick={() => setOpen(false)} className="rounded-md px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100">
                  {item.label}
                </NavLink>
              ))}
              <div className="mt-2 flex gap-2 border-t border-slate-100 pt-3">
                {isAuthenticated ? (
                  <Button key="dashboard" to={homePortal} className="flex-1" onClick={() => setOpen(false)}>My dashboard</Button>
                ) : (
                  <>
                    <Button key="sign-in" to="/login" variant="secondary" className="flex-1" onClick={() => setOpen(false)}>Sign in</Button>
                    <Button key="register" to="/register" className="flex-1" onClick={() => setOpen(false)}>Create account</Button>
                  </>
                )}
              </div>
            </div>
          </nav>
        )}
      </header>

      <main id="main" className="flex-1">
        <AnnouncementBanner className="container-page mt-4" />
        <PageBoundary>
          <Outlet />
        </PageBoundary>
      </main>

      <footer className="mt-16 border-t border-slate-200 bg-white">
        <div className="container-page grid gap-8 py-10 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Logo />
            <p className="text-slate-600">Healthcare assistance for Nepal. Preliminary guidance only — not a substitute for professional care.</p>
          </div>
          <FooterColumn title="Find care" links={[['/doctors', 'Doctors'], ['/hospitals', 'Hospitals'], ['/pharmacies', 'Pharmacies'], ['/medicines', 'Medicines']]} />
          <FooterColumn title="Help" links={[['/emergency', 'Emergency assistance'], ['/symptom-checker', 'Symptom checker'], ['/health', 'Health information'], ['/how-it-works', 'How it works']]} />
          <FooterColumn
            title="Platform"
            links={[['/about', 'About'], ['/contact', 'Contact'], ['/register/doctor', 'Join as a doctor'], ['/register/organization', 'Register a hospital or pharmacy'], ['/privacy', 'Privacy policy'], ['/terms', 'Terms and conditions']]}
          />
        </div>
        <p className="border-t border-slate-100 py-4 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} {APP_NAME}. Academic project — not yet clinically validated or legally reviewed.
        </p>
      </footer>
    </div>
  );
}

function FooterColumn({ title, links }) {
  return (
    <div>
      <h2 className="mb-2 font-semibold text-slate-900">{title}</h2>
      <ul className="space-y-1.5">
        {links.map(([to, label]) => (
          <li key={to}>
            <Link to={to} className="text-slate-600 hover:text-brand-700">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
