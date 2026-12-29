import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Toast from '../../components/shared/Toast';
import ConfirmDialog from '../../components/shared/ConfirmDialog';

const TABS = [
  { path: '/admin', label: 'Overview', end: true },
  { path: '/admin/accounts', label: 'Accounts' },
  { path: '/admin/people', label: 'People' },
  { path: '/admin/logins', label: 'Logins' },
  { path: '/admin/pages', label: 'Pages' },
  { path: '/admin/errors', label: 'Errors' },
  { path: '/admin/pending', label: 'Pending' },
  { path: '/admin/activity', label: 'Activity' },
  { path: '/admin/contact', label: 'Contact' },
  { path: '/admin/exercises', label: 'Exercises' },
  { path: '/admin/videos', label: 'Videos' },
  { path: '/admin/explore', label: 'Explore' },
];

// Deliberately its own standalone layout, not the workout app's AppShell/Header/TabsNav --
// this is an owner-only observability tool, not another workout tab, and has no notion of
// "active person" to carry. Still mounts Toast/ConfirmDialog (unlike the rest of AppShell's
// globals -- PRCelebration, RestTimerBar, offline banners -- which are workout-specific and
// irrelevant here): both are driven by UIContext, which already wraps this shell via App.jsx's
// provider tree, and the Activity tab's "delete all e2e test data" action needs both (a
// confirm-before-delete dialog, then a success toast) -- without mounting them here, calling
// openConfirm()/showToast() from inside the admin routes would update state nothing ever renders.
export default function AdminShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleExit() {
    navigate('/app/log');
  }

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <div style={{ minHeight: 'var(--viewport-min-height)', background: 'var(--color-bg)' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          // Wraps rather than scrolling sideways: ten tabs plus the account controls are wider than
          // a tablet held upright (Duet, 2026-12-18, at 782px and 493px).
          flexWrap: 'wrap',
          gap: 12,
          padding: '16px 24px',
          borderBottom: '1px solid var(--color-border)',
          background: 'var(--color-surface)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800 }}>Admin Portal</div>
          <nav style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {TABS.map((tab) => (
              <NavLink
                key={tab.path}
                to={tab.path}
                end={tab.end}
                style={({ isActive }) => ({
                  padding: '8px 14px',
                  borderRadius: 9,
                  fontSize: 14,
                  fontWeight: 700,
                  textDecoration: 'none',
                  background: isActive ? 'var(--color-subtle-bg)' : 'transparent',
                  color: isActive ? 'var(--color-accent)' : 'var(--color-muted)',
                })}
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ fontSize: 13, color: 'var(--color-muted)', overflowWrap: 'anywhere' }}>{user?.email}</span>
          <button onClick={handleExit} style={linkButtonStyle}>
            Back to app
          </button>
          <button onClick={handleLogout} style={linkButtonStyle}>
            Sign out
          </button>
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '24px' }}>
        <Outlet />
      </div>

      <Toast />
      <ConfirmDialog />
    </div>
  );
}

const linkButtonStyle = {
  background: 'none',
  border: '1px solid var(--color-border)',
  borderRadius: 8,
  padding: '6px 12px',
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--color-text)',
  cursor: 'pointer',
};
