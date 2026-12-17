/**
 * Shell shared by every role-specific portal: sidebar navigation (drawer on mobile), a top bar
 * with the portal switcher and account menu, and an email-verification reminder.
 * Each portal passes its own navigation items, so users only see sections they can use.
 */
import { useId, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate, Link } from 'react-router';
import { Menu, X, LogOut, Settings, Repeat, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import { Logo } from '../components/common/Logo.jsx';
import { EmergencyButton } from '../components/common/EmergencyButton.jsx';
import { NotificationBell } from '../components/common/NotificationBell.jsx';
import { EmailVerificationBanner } from '../components/common/EmailVerificationBanner.jsx';
import { AnnouncementBanner } from '../components/common/AnnouncementBanner.jsx';
import { PageBoundary } from '../components/common/PageBoundary.jsx';
import { useAuth } from '../hooks/useAuth.js';

export function DashboardLayout({ portalLabel, nav, header }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, account, logout } = useAuth();

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      <a href="#dashboard-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Sidebar */}
      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-40 w-64 transform border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0',
          drawerOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label={`${portalLabel} navigation`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
          <Logo to={account?.portals?.length > 1 ? '/portals' : '/'} />
          <button type="button" className="rounded p-1 lg:hidden" onClick={() => setDrawerOpen(false)} aria-label="Close navigation">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{portalLabel}</p>
          {header}
        </div>
        <nav className="flex flex-col gap-0.5 px-2 pb-6">
          {nav.map((item) =>
            item.section ? (
              <p key={item.section} className="mt-4 px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {item.section}
              </p>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
                    isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-100',
                  )
                }
              >
                {item.icon && <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {item.label}
              </NavLink>
            ),
          )}
        </nav>
      </aside>
      {drawerOpen && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <button type="button" className="rounded-md p-2 hover:bg-slate-100 lg:hidden" onClick={() => setDrawerOpen(true)} aria-label="Open navigation">
            <Menu className="h-6 w-6" />
          </button>
          <div className="flex-1" />
          <EmergencyButton compact />
          <NotificationBell />
          <AccountMenu user={user} portals={account?.portals ?? []} onLogout={logout} />
        </header>
        <main id="dashboard-main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <AnnouncementBanner className="mb-4" />
          <EmailVerificationBanner />
          <PageBoundary>
            <Outlet />
          </PageBoundary>
        </main>
      </div>
    </div>
  );
}

/**
 * Account dropdown as a disclosure: a button that shows or hides a short list of links. Escape or a
 * click outside closes it and returns focus to the button.
 */
function AccountMenu({ user, portals, onLogout }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const buttonRef = useRef(null);
  const panelId = useId();
  const close = ({ refocus = false } = {}) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const itemClass = 'flex items-center gap-2 px-4 py-2 text-sm hover:bg-slate-50';
  return (
    <div className="relative" onKeyDown={(e) => open && e.key === 'Escape' && close({ refocus: true })}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-100"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800" aria-hidden="true">
          {user?.name?.[0]?.toUpperCase() ?? '?'}
        </span>
        {/* The name is the button's label: hidden visually on phones, but always read out. */}
        <span className="sr-only sm:not-sr-only sm:block sm:max-w-[10rem] sm:truncate sm:font-medium">
          {user?.name ?? 'Your account'}
          <span className="sr-only">, account menu</span>
        </span>
        <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => close()} aria-hidden="true" />
          <div id={panelId} className="absolute right-0 z-20 mt-2 w-64 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
            <p className="truncate px-4 py-2 text-xs text-slate-500">{user?.email}</p>
            {portals.length > 1 && (
              <nav aria-label="Switch portal">
                <p className="px-4 pt-2 text-xs font-semibold uppercase text-slate-500" aria-hidden="true">Switch portal</p>
                <ul>
                  {portals.map((p) => (
                    <li key={p.key}>
                      <Link to={p.path} onClick={() => close()} className={itemClass}>
                        <Repeat className="h-4 w-4 text-slate-400" aria-hidden="true" /> {p.label}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="my-1 border-t border-slate-100" />
              </nav>
            )}
            <Link to="/account" onClick={() => close()} className={itemClass}>
              <Settings className="h-4 w-4 text-slate-400" aria-hidden="true" /> Account settings
            </Link>
            <button
              type="button"
              onClick={async () => {
                close();
                await onLogout();
                navigate('/login');
              }}
              className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-red-700 hover:bg-red-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
