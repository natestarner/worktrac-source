import { useMemo, useState } from 'react';
import SearchInput from '../shared/SearchInput';
import { applyAdminTableView } from './adminTableView';
import { loadTablePref, saveTablePref } from '../../lib/adminTablePrefs';
import { useGrowingList } from '../history/useGrowingList';

// Rows drawn at first, then per scroll. Accounts on lower is ~13,000 rows, and drawing them all froze
// the tab for over 45s (Duet, 2026-12-18). Only the DRAWING is paged: the filter, the sort and the
// "N of M" count still read every row, so filtering finds a row that has not been drawn.
export const ADMIN_TABLE_FIRST_PAGE = 100;
const ADMIN_TABLE_PAGE = 200;

function sortState(direction) {
  if (direction === 'asc') return 'ascending';
  if (direction === 'desc') return 'descending';
  return 'none';
}

// Shared table for the admin portal's lists. Every table sorts by a column (click once for
// ascending, again for descending, a third time to return to the order the server sent) and
// filters from one search box. Both are remembered on this device, per table, so leaving the
// tab or reloading does not clear them.
//
// `name` is the accessible name of the table and of its search box ("Filter Households"), and
// it is what keeps two tables on one screen (Pages, Errors) from sharing a label. `tableId`
// is the storage key; without one the table still sorts and filters, it just forgets on reload.
export default function AdminTable({ tableId, name, columns, rows, rowKey, emptyMessage }) {
  const [query, setQuery] = useState(() => (tableId ? loadTablePref(tableId).query : ''));
  const [sort, setSort] = useState(() => {
    if (!tableId) return null;
    const pref = loadTablePref(tableId);
    if (!pref.sortKey || (pref.sortDir !== 'asc' && pref.sortDir !== 'desc')) return null;
    return { key: pref.sortKey, dir: pref.sortDir };
  });

  const activeSort =
    sort && columns.some((column) => column.key === sort.key && column.sortable !== false) ? sort : null;

  const view = useMemo(
    () => applyAdminTableView(columns, rows, query, activeSort),
    [columns, rows, query, activeSort],
  );
  const { shown, more, sentinelRef } = useGrowingList(view.length, {
    first: ADMIN_TABLE_FIRST_PAGE,
    step: ADMIN_TABLE_PAGE,
  });
  const drawn = more ? view.slice(0, shown) : view;

  function commit(nextQuery, nextSort) {
    if (!tableId) return;
    saveTablePref(tableId, {
      query: nextQuery,
      sortKey: nextSort?.key ?? null,
      sortDir: nextSort?.dir ?? null,
    });
  }

  function changeQuery(nextQuery) {
    setQuery(nextQuery);
    commit(nextQuery, activeSort);
  }

  function toggleSort(key) {
    let next;
    if (!activeSort || activeSort.key !== key) next = { key, dir: 'asc' };
    else if (activeSort.dir === 'asc') next = { key, dir: 'desc' };
    else next = null;
    setSort(next);
    commit(query, next);
  }

  const filtering = query.trim().length > 0;
  if (!filtering && rows.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '48px 20px', color: 'var(--color-faint)', fontSize: 14 }}>
        {emptyMessage}
      </div>
    );
  }

  const label = name || 'table';

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          marginBottom: 'var(--space-3)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: '1 1 240px', maxWidth: 420 }}>
          <SearchInput
            type="search"
            value={query}
            placeholder="Filter"
            aria-label={`Filter ${label}`}
            autoComplete="off"
            onChange={(event) => changeQuery(event.target.value)}
            onClear={() => changeQuery('')}
          />
        </div>
        {filtering ? (
          <div aria-live="polite" style={{ color: 'var(--color-muted)', fontSize: 'var(--text-sm)' }}>
            {view.length} of {rows.length}
          </div>
        ) : null}
      </div>
      <div
        style={{
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 16,
          overflow: 'auto',
        }}
      >
        <table aria-label={label} style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr>
              {columns.map((column) => {
                const sorted = activeSort?.key === column.key ? activeSort.dir : null;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={sortState(sorted)}
                    style={headerCellStyle}
                  >
                    {column.sortable === false ? (
                      column.label
                    ) : (
                      <button
                        type="button"
                        className="pressable"
                        onClick={() => toggleSort(column.key)}
                        aria-label={`Sort by ${column.label}`}
                        style={{
                          ...sortButtonStyle,
                          color: sorted ? 'var(--color-accent-text)' : 'inherit',
                        }}
                      >
                        {column.label}
                        {sorted ? (
                          <span aria-hidden="true">{sorted === 'asc' ? '↑' : '↓'}</span>
                        ) : null}
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {view.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  style={{
                    textAlign: 'center',
                    padding: '48px 20px',
                    color: 'var(--color-muted)',
                    fontSize: 14,
                  }}
                >
                  No rows match this filter.
                </td>
              </tr>
            ) : (
              drawn.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      style={{
                        padding: '12px 16px',
                        borderBottom: '1px solid var(--color-border)',
                        whiteSpace: column.wrap ? 'normal' : 'nowrap',
                        maxWidth: column.wrap ? 420 : undefined,
                      }}
                    >
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {more ? (
        <div ref={sentinelRef} style={{ padding: 'var(--space-3) 0', color: 'var(--color-muted)', fontSize: 'var(--text-sm)', textAlign: 'center' }}>
          Showing {shown.toLocaleString()} of {view.length.toLocaleString()}. Scroll for more, or filter.
        </div>
      ) : null}
    </div>
  );
}

const headerCellStyle = {
  textAlign: 'left',
  padding: '0 16px',
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--color-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  borderBottom: '1px solid var(--color-border)',
  whiteSpace: 'nowrap',
};

const sortButtonStyle = {
  background: 'none',
  border: 'none',
  padding: '12px 0',
  margin: 0,
  font: 'inherit',
  color: 'inherit',
  letterSpacing: 'inherit',
  textTransform: 'inherit',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 44,
};
