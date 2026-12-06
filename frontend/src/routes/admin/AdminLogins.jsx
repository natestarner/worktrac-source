import { useCallback } from 'react';
import { listLogins } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { formatDateTime } from '../../utils/datetime';
import AdminTable from '../../components/admin/AdminTable';
import { AdminPill, LastSeen, Platforms, SignInMethods } from '../../components/admin/AdminUsage';
import { platformsText, signInMethodsText } from '../../components/admin/adminLabels';
import Skeleton from '../../components/shared/Skeleton';

// The household role as the app says it: MANAGER is "Trusted" everywhere a person sees it.
const ROLE_LABELS = { OWNER: 'Owner', MANAGER: 'Trusted', MEMBER: 'Member' };

const COLUMNS = [
  {
    key: 'email',
    label: 'Login',
    render: (row) => (
      <span>
        {row.email}
        {row.platformRole === 'ADMIN' ? <AdminPill>ADMIN</AdminPill> : null}
        {row.lockedUntil ? (
          <AdminPill title={`Locked out until ${formatDateTime(row.lockedUntil)}`}>Locked</AdminPill>
        ) : null}
      </span>
    ),
    filterText: (row) =>
      `${row.platformRole === 'ADMIN' ? 'ADMIN' : ''} ${row.lockedUntil ? 'Locked' : ''}`.trim(),
  },
  { key: 'accountName', label: 'Household' },
  {
    key: 'accountRole',
    label: 'Role',
    render: (row) => ROLE_LABELS[row.accountRole] ?? row.accountRole,
    filterText: (row) => ROLE_LABELS[row.accountRole] ?? '',
    sortValue: (row) => ROLE_LABELS[row.accountRole] ?? row.accountRole,
  },
  { key: 'personName', label: 'Signs in as', render: (row) => row.personName || '—' },
  {
    key: 'signInMethods',
    label: 'Sign-in',
    render: (row) => <SignInMethods methods={row.signInMethods} />,
    filterText: (row) => signInMethodsText(row.signInMethods),
    sortValue: (row) => signInMethodsText(row.signInMethods),
  },
  {
    key: 'lastSeenOn',
    label: 'Last seen',
    render: (row) => <LastSeen lastSeenOn={row.lastSeenOn} activeDaysLast30={row.activeDaysLast30} />,
    filterText: (row) => (row.lastSeenOn == null ? '' : `${row.activeDaysLast30} of last 30 days`),
  },
  {
    key: 'platformsLast30',
    label: 'Used on (30 days)',
    render: (row) => <Platforms platforms={row.platformsLast30} />,
    filterText: (row) => platformsText(row.platformsLast30),
    sortValue: (row) => platformsText(row.platformsLast30),
  },
  // The App Store build is the one that can be months behind, so it is what support asks first.
  { key: 'latestClientBuild', label: 'App build', render: (row) => row.latestClientBuild || '—' },
  { key: 'customExercisesCreated', label: 'Exercises added' },
  { key: 'createdAt', label: 'Created', render: (row) => formatDateTime(row.createdAt) },
];

export default function AdminLogins() {
  const fetchFn = useCallback(() => listLogins(), []);
  const { data: logins, loading, error } = useAdminData(fetchFn);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} height={40} />
        ))}
      </div>
    );
  }

  if (error) {
    return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  }

  return (
    <AdminTable
      tableId="logins"
      name="Logins"
      columns={COLUMNS}
      rows={logins}
      // A login in two households is two rows.
      rowKey={(row) => `${row.userId}-${row.accountId}`}
      emptyMessage="No logins yet."
    />
  );
}
