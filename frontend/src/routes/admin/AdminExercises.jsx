import { useCallback } from 'react';
import { getWantedExercises } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import AdminTable from '../../components/admin/AdminTable';
import { AdminSection } from '../../components/admin/AdminSection';
import Skeleton from '../../components/shared/Skeleton';

// Exercises people added as their own, ranked by how many households wanted each: what to add to the library, or to
// search, next. The server leaves out any name fewer than `minimumHouseholds` households added, so a private one
// ("Dr. Lee's knee thing") never reaches this page (admin-portal.md).

// What to do about a name. The suggestion is the server's guess from the search's own matching, so it is worded as one.
function fixText(row) {
  if (row.fix === 'OTHER_NAME') return `Looks like ${row.libraryName}. Add the name to search.`;
  if (row.fix === 'IGNORE') return 'Too general to be one exercise. Ignore it.';
  return 'Not in Huddle. Add the exercise.';
}

// Two columns, with what to do under the name, so the whole table fits on a phone.
const COLUMNS = [
  {
    key: 'name',
    label: 'Exercise',
    wrap: true,
    render: (row) => (
      <>
        <div style={{ fontWeight: 700 }}>{row.name}</div>
        <div style={{ marginTop: 2, fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>{fixText(row)}</div>
      </>
    ),
    filterText: (row) => `${row.name} ${fixText(row)}`,
  },
  { key: 'households', label: 'Households' },
];

function hiddenNote({ hiddenNames, minimumHouseholds }) {
  if (!hiddenNames) return '';
  const names = hiddenNames === 1 ? '1 more name was' : `${hiddenNames.toLocaleString()} more names were`;
  return ` ${names} added by fewer than ${minimumHouseholds} households, so ${hiddenNames === 1 ? 'it stays' : 'they stay'} hidden.`;
}

export default function AdminExercises() {
  const fetchFn = useCallback(() => getWantedExercises(), []);
  const { data, loading, error } = useAdminData(fetchFn);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} height={40} />
        ))}
      </div>
    );
  }

  if (error) {
    return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  }

  return (
    <AdminSection
      title="Exercises people wanted"
      note={`What people added as their own exercise, most wanted first.${hiddenNote(data)}`}
    >
      <AdminTable
        tableId="wanted-exercises"
        name="Exercises people wanted"
        columns={COLUMNS}
        rows={data.exercises}
        rowKey={(row) => row.name}
        emptyMessage={`No exercise has been added by ${data.minimumHouseholds} households yet.`}
      />
    </AdminSection>
  );
}
