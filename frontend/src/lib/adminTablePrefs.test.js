import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadTablePref, saveTablePref } from './adminTablePrefs';

const KEY = 'worktrac-admin-table-prefs';

describe('admin table prefs', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('round-trips a sort and a filter, and a later write keeps what was already stored', () => {
    saveTablePref('accounts', { query: 'plus', sortKey: 'setCount', sortDir: 'desc' });
    saveTablePref('accounts', { onlyIssues: true });
    expect(loadTablePref('accounts')).toEqual({
      query: 'plus',
      sortKey: 'setCount',
      sortDir: 'desc',
      onlyIssues: true,
    });
    expect(loadTablePref('people')).toMatchObject({ query: '', sortKey: null, onlyIssues: false });
  });

  it('ignores a corrupt blob and a sort direction it does not know', () => {
    localStorage.setItem(KEY, '{');
    expect(loadTablePref('accounts')).toMatchObject({ query: '', sortKey: null, sortDir: null });

    localStorage.setItem(
      KEY,
      JSON.stringify({ accounts: { query: 4, sortKey: 'name', sortDir: 'sideways' } }),
    );
    expect(loadTablePref('accounts')).toMatchObject({ query: '', sortKey: 'name', sortDir: null });
  });

  it('degrades to the defaults when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(loadTablePref('accounts').query).toBe('');

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => saveTablePref('accounts', { query: 'plus' })).not.toThrow();
  });
});
