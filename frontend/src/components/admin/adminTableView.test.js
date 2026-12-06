import { describe, expect, it } from 'vitest';
import { applyAdminTableView } from './adminTableView';
import { formatDateTime } from '../../utils/datetime';

const columns = [
  { key: 'name', label: 'Name' },
  { key: 'count', label: 'Count' },
  { key: 'createdAt', label: 'Created' },
  { key: 'actions', label: 'Actions', filter: false, sortable: false },
];

const rows = [
  { id: 1, name: 'Alpha', count: 10, createdAt: '2026-01-02T00:00:00Z', actions: 'Change plan' },
  { id: 2, name: 'Bravo', count: 2, createdAt: '2026-03-15T15:04:00Z', actions: 'Change plan' },
  { id: 3, name: 'Charlie', count: null, createdAt: null, actions: 'Change plan' },
];

describe('applyAdminTableView', () => {
  it('keeps the server order until a sort is chosen', () => {
    expect(applyAdminTableView(columns, rows, '', null).map((row) => row.name)).toEqual([
      'Alpha',
      'Bravo',
      'Charlie',
    ]);
  });

  it('sorts numbers numerically and leaves empty values last in either direction', () => {
    expect(applyAdminTableView(columns, rows, '', { key: 'count', dir: 'asc' }).map((row) => row.name)).toEqual([
      'Bravo',
      'Alpha',
      'Charlie',
    ]);
    expect(applyAdminTableView(columns, rows, '', { key: 'count', dir: 'desc' }).map((row) => row.name)).toEqual([
      'Alpha',
      'Bravo',
      'Charlie',
    ]);
  });

  it('requires every word, and a date matches the words on screen', () => {
    const month = formatDateTime('2026-03-15T15:04:00Z').split(' ')[0];
    expect(applyAdminTableView(columns, rows, `bravo ${month}`, null).map((row) => row.id)).toEqual([2]);
    expect(applyAdminTableView(columns, rows, `${month} alpha`, null)).toEqual([]);
  });

  it('does not match a column that is excluded from filtering, and does not sort one that cannot', () => {
    expect(applyAdminTableView(columns, rows, 'Change', null)).toEqual([]);
    expect(applyAdminTableView(columns, rows, '', { key: 'actions', dir: 'asc' }).map((row) => row.id)).toEqual([
      1, 2, 3,
    ]);
  });

  it('searches words a column adds beyond the raw field', () => {
    const planColumns = [{ key: 'plan', label: 'Plan', filterText: (row) => (row.comped ? 'comp' : '') }];
    const plans = [
      { plan: 'PLUS', comped: true },
      { plan: 'PLUS', comped: false },
    ];
    expect(applyAdminTableView(planColumns, plans, 'comp', null)).toEqual([plans[0]]);
    expect(applyAdminTableView(planColumns, plans, 'plus', null)).toEqual(plans);
  });
});
