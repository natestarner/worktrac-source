import { useCallback } from 'react';
import { getPageViews } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { formatCalendarDay } from '../../utils/datetime';
import AdminTable from '../../components/admin/AdminTable';
import { AdminSection, StatTiles, StatTilesSkeleton } from '../../components/admin/AdminSection';
import { share } from '../../components/admin/adminFormat';

const SOURCE_LABELS = { MARKETING: 'Website', APP: 'Web app' };

const PAGE_COLUMNS = [
  {
    key: 'source',
    label: 'Where',
    render: (row) => SOURCE_LABELS[row.source] ?? row.source,
    filterText: (row) => SOURCE_LABELS[row.source] ?? '',
    sortValue: (row) => SOURCE_LABELS[row.source] ?? row.source,
  },
  { key: 'page', label: 'Page' },
  { key: 'today', label: 'Today' },
  { key: 'last7Days', label: '7 days' },
  { key: 'last30Days', label: '30 days' },
];

const REFERRER_COLUMNS = [
  { key: 'host', label: 'Site' },
  { key: 'views', label: 'Visits · 30 days' },
];

const DAY_COLUMNS = [
  { key: 'day', label: 'Day (UTC)', render: (row) => formatCalendarDay(row.day) },
  { key: 'marketing', label: 'Website' },
  { key: 'app', label: 'Web app' },
];

// "2026-12" -> "December 2026". Built from its parts, so no time zone can move it to another month.
function monthName(month) {
  const [year, number] = month.split('-').map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

const FIRST_WORKOUT_COLUMNS = [
  { key: 'month', label: 'Signed up (UTC)', render: (row) => monthName(row.month), filterText: (row) => monthName(row.month) },
  { key: 'newHouseholds', label: 'New households' },
  {
    key: 'within7Days',
    label: 'Logged within 7 days',
    // Of the households that have had their seven days, so a new sign-up never drags the share down.
    render: (row) => share(row.within7Days, row.newHouseholds - row.tooNew),
  },
  { key: 'later', label: 'Logged later' },
  { key: 'never', label: 'Not logged' },
  { key: 'tooNew', label: 'Still in first 7 days' },
];

function firstWorkoutNote(excluded) {
  const base =
    'When new households first log a workout. A workout needs at least one set, and imports don’t count. ' +
    'The percentage leaves out households still in their first 7 days.';
  if (!excluded) return base;
  return `${base} ${excluded} of Huddle’s own ${excluded === 1 ? 'account is' : 'accounts are'} left out.`;
}

export default function AdminPages() {
  const fetchFn = useCallback(() => getPageViews(), []);
  const { data, loading, error } = useAdminData(fetchFn);

  if (loading) {
    return <StatTilesSkeleton count={5} />;
  }

  if (error) {
    return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  }

  const f = data.funnel;
  // Missing for the minutes of a deploy when this page is newer than the server.
  const firstWorkouts = data.firstWorkouts;
  // Newest first reads better as a list; the API sends oldest first.
  const days = [...data.days].reverse();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <AdminSection
        title="Sign-up funnel · last 30 days"
        note={
          'Each step is counted on its own: page counts are anonymous, so these are not the same people ' +
          'moving through. Read them as proportions of the step before.'
        }
      >
        <StatTiles
          tiles={[
            { label: 'Website page views', value: f.marketingViews },
            { label: 'Sign-up page views', value: share(f.signUpPageViews, f.marketingViews) },
            { label: 'Sign-ups started', value: share(f.signUpsStarted, f.signUpPageViews) },
            { label: 'Households created', value: share(f.householdsCreated, f.signUpsStarted) },
            { label: 'Logged a first workout', value: share(f.newHouseholdsThatLoggedAWorkout, f.householdsCreated) },
          ]}
        />
      </AdminSection>

      {firstWorkouts && (
        <AdminSection title="First workout by sign-up month" note={firstWorkoutNote(firstWorkouts.excludedHouseholds)}>
          <AdminTable
            tableId="first-workouts"
            name="First workouts"
            columns={FIRST_WORKOUT_COLUMNS}
            rows={firstWorkouts.months}
            rowKey={(row) => row.month}
            emptyMessage="No new households yet."
          />
        </AdminSection>
      )}

      <AdminSection
        title="Pages"
        note={
          'How many times each page was opened, on the website and in the web app. The App Store app sends ' +
          'nothing. Approximate: a blocked or dropped beacon is not counted. Nothing about who opened a ' +
          'page is kept.'
        }
      >
        <AdminTable
          tableId="pages"
          name="Pages"
          columns={PAGE_COLUMNS}
          rows={data.pages}
          rowKey={(row) => `${row.source}${row.page}`}
          emptyMessage="No page views counted in the last 30 days."
        />
      </AdminSection>

      <AdminSection title="Sites that sent visitors" note="Other sites that linked to the website, last 30 days.">
        <AdminTable
          tableId="page-referrers"
          name="Referrers"
          columns={REFERRER_COLUMNS}
          rows={data.referrers}
          rowKey={(row) => row.host}
          emptyMessage="No visits from other sites yet."
        />
      </AdminSection>

      <AdminSection title="By day">
        <AdminTable
          tableId="page-days"
          name="Days"
          columns={DAY_COLUMNS}
          rows={days}
          rowKey={(row) => row.day}
          emptyMessage="No days counted yet."
        />
      </AdminSection>
    </div>
  );
}
