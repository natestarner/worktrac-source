import { useCallback } from 'react';
import { getOverview } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { platformLabel } from '../../components/admin/adminLabels';
import { AdminSection, StatTiles, StatTilesSkeleton } from '../../components/admin/AdminSection';
import { share } from '../../components/admin/adminFormat';

const PLAN_LABELS = { FREE: 'Free', PLUS: 'Plus', PRO: 'Pro' };

export default function AdminOverview() {
  const fetchFn = useCallback(() => getOverview(), []);
  const { data: overview, loading, error } = useAdminData(fetchFn);

  if (loading) {
    return <StatTilesSkeleton />;
  }

  if (error) {
    return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  }

  const households = overview.totalAccounts;
  const platforms = overview.activeLoginsByPlatformLast30Days ?? {};
  const plans = overview.accountsByPlan ?? {};

  const sections = [
    {
      title: 'Totals',
      tiles: [
        { label: 'Households', value: overview.totalAccounts },
        { label: 'Users', value: overview.totalUsers },
        { label: 'People tracked', value: overview.totalPeople },
        { label: 'Workout sessions', value: overview.totalSessions },
        { label: 'Sets logged', value: overview.totalSets },
        { label: 'Pending registrations', value: overview.pendingRegistrations },
      ],
    },
    {
      title: 'Needs a look',
      note: 'A household can be in more than one of these.',
      tiles: [
        { label: 'Past due', value: overview.pastDueAccounts ?? 0 },
        { label: 'Set to cancel', value: overview.cancelingAccounts ?? 0 },
        { label: 'Comped', value: overview.compedAccounts ?? 0 },
      ],
    },
    {
      title: 'Growth and activity',
      tiles: [
        { label: 'Signups · last 7 days', value: overview.signupsLast7Days },
        { label: 'Signups · last 30 days', value: overview.signupsLast30Days },
        { label: 'Households logging · 7 days', value: overview.activeAccountsLast7Days },
        { label: 'Households logging · 30 days', value: overview.activeAccountsLast30Days },
        // Opened the app, whether or not a workout was logged. Days are UTC.
        { label: 'Logins seen · today', value: overview.activeLoginsToday },
        { label: 'Logins seen · 7 days', value: overview.activeLoginsLast7Days },
        { label: 'Logins seen · 30 days', value: overview.activeLoginsLast30Days },
        ...Object.entries(platforms).map(([platform, count]) => ({
          label: `On ${platformLabel(platform)} · 30 days`,
          value: count,
        })),
      ],
    },
    {
      title: 'Sign-in methods',
      note: 'Logins that belong to a household. One login can have more than one method.',
      tiles: [
        { label: 'Logins', value: overview.loginsTotal },
        { label: 'Password', value: share(overview.passwordLogins, overview.loginsTotal) },
        { label: 'Apple', value: share(overview.appleLogins, overview.loginsTotal) },
        { label: 'Google', value: share(overview.googleLogins, overview.loginsTotal) },
        { label: 'Apple or Google only', value: share(overview.loginsWithoutPassword, overview.loginsTotal) },
      ],
    },
    {
      title: 'Plans',
      tiles: Object.entries(plans).map(([plan, count]) => ({
        label: PLAN_LABELS[plan] ?? plan,
        value: share(count, households),
      })),
    },
    {
      title: 'Feature use',
      note: 'Households that have used each at least once.',
      tiles: [
        { label: 'Made a routine', value: share(overview.accountsWithRoutines, households) },
        { label: 'Added their own exercise', value: share(overview.accountsWithCustomExercises, households) },
        { label: 'Recorded a check-in', value: share(overview.accountsWithCheckIns, households) },
        { label: 'More than one login', value: share(overview.accountsWithMoreThanOneLogin, households) },
        { label: 'Never logged a workout', value: share(overview.accountsWithoutWorkouts, households) },
      ],
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {sections.map((section) => (
        <AdminSection key={section.title} title={section.title} note={section.note}>
          <StatTiles tiles={section.tiles} />
        </AdminSection>
      ))}
    </div>
  );
}
