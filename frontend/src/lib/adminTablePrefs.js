// Sort and filter choices for the admin portal's tables, remembered on this device.
//
// The portal is one person's tool, and the choice is about the screen rather than about a
// household, so it is device-global: the same browser keeps "Plus, newest first" after a reload,
// a tab change, or signing out and back in. localStorage, read synchronously, so the first paint
// is already sorted -- a flash of the server's order and then a jump is the reset this exists
// to avoid.
//
// Every access is wrapped. Private mode, a full quota, or a value that is not JSON degrades to
// "start from the server's order for this visit". Nothing queued or logged depends on it, and a
// throw here would blank the portal over a preference.

const STORAGE_KEY = 'worktrac-admin-table-prefs';

export function emptyTablePref() {
  return { query: '', sortKey: null, sortDir: null, onlyIssues: false };
}

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    // Unreadable storage, or a value that is not JSON. The tables still sort and filter until
    // reload; they just cannot remember it. A view preference carries no queued work.
    return {};
  }
}

export function loadTablePref(tableId) {
  if (!tableId) return emptyTablePref();
  const raw = readAll()[tableId];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyTablePref();
  return {
    query: typeof raw.query === 'string' ? raw.query : '',
    sortKey: typeof raw.sortKey === 'string' && raw.sortKey ? raw.sortKey : null,
    sortDir: raw.sortDir === 'desc' ? 'desc' : raw.sortDir === 'asc' ? 'asc' : null,
    onlyIssues: raw.onlyIssues === true,
  };
}

// Merges into that table's existing record, so the activity screen's "only issues" checkbox and
// the table's own search box do not wipe each other.
export function saveTablePref(tableId, partial) {
  if (!tableId || !partial) return;
  try {
    const all = readAll();
    const prev = all[tableId];
    const base = prev && typeof prev === 'object' && !Array.isArray(prev) ? prev : {};
    all[tableId] = { ...base, ...partial };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage refused. The choice still applies until reload. Nothing the admin recorded is lost.
  }
}
