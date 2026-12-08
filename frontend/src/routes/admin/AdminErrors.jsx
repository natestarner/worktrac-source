import { useCallback } from 'react';
import { getErrors } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { formatDateTime } from '../../utils/datetime';
import AdminTable from '../../components/admin/AdminTable';
import { AdminPill } from '../../components/admin/AdminUsage';
import { AdminSection, StatTiles, StatTilesSkeleton } from '../../components/admin/AdminSection';
import { shortClassName } from '../../components/admin/adminFormat';

// What each kind means, in the words someone triaging would use.
const KIND_LABELS = { DATABASE: 'Database', SERVER: 'Server', UNAVAILABLE: 'Unavailable' };

function Endpoint({ row }) {
  return (
    <code style={{ fontSize: 13 }}>
      {row.method ? `${row.method} ` : ''}
      {row.route || '—'}
    </code>
  );
}

const GROUP_COLUMNS = [
  { key: 'kind', label: 'Kind', render: (row) => <AdminPill>{KIND_LABELS[row.kind] ?? row.kind}</AdminPill> },
  {
    key: 'route',
    label: 'Endpoint',
    render: (row) => <Endpoint row={row} />,
    filterText: (row) => row.method ?? '',
  },
  {
    key: 'exceptionClass',
    label: 'Error',
    render: (row) => <span title={row.exceptionClass || undefined}>{shortClassName(row.exceptionClass)}</span>,
  },
  { key: 'last24Hours', label: '24 hours' },
  { key: 'last7Days', label: '7 days' },
  { key: 'total', label: '30 days' },
  { key: 'lastSeen', label: 'Last seen', render: (row) => formatDateTime(row.lastSeen) },
  { key: 'latestMessage', label: 'Latest message', wrap: true, render: (row) => row.latestMessage || '—' },
];

const RECENT_COLUMNS = [
  { key: 'occurredAt', label: 'When', render: (row) => formatDateTime(row.occurredAt) },
  { key: 'status', label: 'Status' },
  {
    key: 'route',
    label: 'Endpoint',
    render: (row) => <Endpoint row={row} />,
    filterText: (row) => row.method ?? '',
  },
  { key: 'userEmail', label: 'Login', render: (row) => row.userEmail || '—' },
  { key: 'clientBuild', label: 'App build', render: (row) => row.clientBuild || '—' },
  // Paste into the "one person's request trail" query in docs/azure-read-only-access.md.
  {
    key: 'correlationId',
    label: 'Correlation id',
    render: (row) => (row.correlationId ? <code style={{ fontSize: 12 }}>{row.correlationId}</code> : '—'),
  },
  { key: 'message', label: 'Message', wrap: true, render: (row) => row.message || '—' },
];

export default function AdminErrors() {
  const fetchFn = useCallback(() => getErrors(), []);
  const { data, loading, error } = useAdminData(fetchFn);

  if (loading) {
    return <StatTilesSkeleton count={3} />;
  }

  if (error) {
    return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <AdminSection
        title="Server errors"
        note={
          `Requests the server answered with a 500 or 503, kept for 30 days. At most ${data.perMinuteCap} a ` +
          'minute are kept per server, so an outage shows as a sample. A database that is completely ' +
          'down cannot be recorded here; that shows in the Azure alerts instead.'
        }
      >
        <StatTiles
          tiles={[
            { label: 'Last 24 hours', value: data.last24Hours },
            { label: 'Last 7 days', value: data.last7Days },
            { label: 'Last 30 days', value: data.last30Days },
          ]}
        />
      </AdminSection>

      <AdminSection title="By endpoint" note="The same error from the same endpoint, counted together, newest first.">
        <AdminTable
          tableId="errors-by-endpoint"
          name="Errors by endpoint"
          columns={GROUP_COLUMNS}
          rows={data.groups}
          rowKey={(row) => `${row.kind}|${row.method}|${row.route}|${row.exceptionClass}`}
          emptyMessage="No server errors in the last 30 days."
        />
      </AdminSection>

      <AdminSection
        title="Most recent"
        note="One by one. The correlation id finds the request's full trail, stack trace included, in the container logs."
      >
        <AdminTable
          tableId="errors-recent"
          name="Recent errors"
          columns={RECENT_COLUMNS}
          rows={data.recent}
          rowKey={(row) => row.id}
          emptyMessage="No server errors in the last 30 days."
        />
      </AdminSection>
    </div>
  );
}
