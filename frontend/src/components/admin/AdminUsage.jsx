import { formatCalendarDay } from '../../utils/datetime';
import { methodLabel, platformLabel } from './adminLabels';

// Small shared pieces for the usage columns the Accounts, People and Logins tabs all show, so the
// three tabs name a sign-in method, a platform and "last seen" the same way.

export function AdminPill({ children, title }) {
  return (
    <span
      title={title}
      style={{
        display: 'inline-block',
        fontSize: 12,
        fontWeight: 700,
        padding: '2px 8px',
        borderRadius: 6,
        marginRight: 4,
        background: 'var(--color-subtle-bg)',
        color: 'var(--color-muted)',
      }}
    >
      {children}
    </span>
  );
}

// "Password · Google" for a login, or "Password 2 · Apple 1" for a household, where each count is
// how many of its logins can sign in that way.
export function SignInMethods({ methods }) {
  if (!methods || methods.length === 0) return '—';
  return methods.map((m) => <AdminPill key={m}>{methodLabel(m)}</AdminPill>);
}

export function HouseholdSignIns({ row }) {
  const parts = [
    ['PASSWORD', row.passwordLoginCount],
    ['APPLE', row.appleLoginCount],
    ['GOOGLE', row.googleLoginCount],
  ].filter(([, count]) => count > 0);
  if (parts.length === 0) return '—';
  return parts.map(([method, count]) => (
    <AdminPill key={method} title={`${count} login${count === 1 ? '' : 's'} can sign in with ${methodLabel(method)}`}>
      {methodLabel(method)} {count}
    </AdminPill>
  ));
}

export function Platforms({ platforms }) {
  if (!platforms || platforms.length === 0) return '—';
  return platforms.map((p) => <AdminPill key={p}>{platformLabel(p)}</AdminPill>);
}

// "Nov 30, 2026 · 12 of 30 days". Null means nobody has used it since the record began (V112), which
// is not the same as never -- the hover says so.
export function LastSeen({ lastSeenOn, activeDaysLast30 }) {
  if (!lastSeenOn) {
    return <span title="Not seen since sign-in activity started being recorded">—</span>;
  }
  return (
    <span title="Days are UTC">
      {formatCalendarDay(lastSeenOn)}
      <span style={{ display: 'block', fontSize: 12, color: 'var(--color-muted)' }}>
        {activeDaysLast30} of last 30 days
      </span>
    </span>
  );
}
