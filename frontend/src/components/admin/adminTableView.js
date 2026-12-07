import { formatCalendarDay, formatDateTime } from '../../utils/datetime';

// Client-side view of one admin table. The portal already holds the rows (one grouped read per
// screen), so sorting and filtering them here is the same list the server sent, in every
// condition the portal can be opened in. There is no second request to fail.

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// What a cell contributes to the search box. A date matches both the stored value and the words
// on screen ("Mar 15"), because those are the two things a person actually types. An array of
// codes matches each code. Objects contribute nothing until the column says what to show.
function primitiveText(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') {
    if (ISO_DATE_TIME.test(value)) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return value;
      return `${value} ${formatDateTime(value)}`;
    }
    if (ISO_DAY.test(value)) {
      const formatted = formatCalendarDay(value);
      return formatted === '—' ? value : `${value} ${formatted}`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => primitiveText(item)).filter(Boolean).join(' ');
  }
  return '';
}

export function columnSearchText(column, row) {
  if (column.filter === false) return '';
  const base = primitiveText(row[column.key]);
  const extra = typeof column.filterText === 'function' ? column.filterText(row) : '';
  return `${base} ${extra ?? ''}`.trim();
}

export function columnSortValue(column, row) {
  if (typeof column.sortValue === 'function') return column.sortValue(row);
  const raw = row[column.key];
  if (raw == null || typeof raw === 'object') return null;
  return raw;
}

function isEmptySortValue(value) {
  return value == null || value === '';
}

// Empty values stay at the bottom in both directions: a household with no last workout is not
// "first" when the column is newest-first, and it is not a zero.
export function compareSortValues(a, b, direction) {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  let cmp;
  if (typeof a === 'number' && typeof b === 'number') cmp = a - b;
  else if (typeof a === 'boolean' && typeof b === 'boolean') cmp = Number(a) - Number(b);
  else cmp = String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  if (Number.isNaN(cmp)) return 0;
  return direction === 'desc' ? -cmp : cmp;
}

export function applyAdminTableView(columns, rows, query, sort) {
  const terms = String(query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  let view = rows;
  if (terms.length > 0) {
    view = rows.filter((row) => {
      const haystack = columns
        .map((column) => columnSearchText(column, row))
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }
  const column = sort && columns.find((candidate) => candidate.key === sort.key && candidate.sortable !== false);
  if (!column || (sort.dir !== 'asc' && sort.dir !== 'desc')) return view;
  return view
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const cmp = compareSortValues(columnSortValue(column, a.row), columnSortValue(column, b.row), sort.dir);
      return cmp !== 0 ? cmp : a.index - b.index;
    })
    .map((entry) => entry.row);
}
