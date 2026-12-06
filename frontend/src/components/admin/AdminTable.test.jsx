import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import AdminTable from './AdminTable';

const columns = [
  { key: 'name', label: 'Name' },
  { key: 'count', label: 'Count' },
  {
    key: 'actions',
    label: 'Plan actions',
    sortable: false,
    filter: false,
    render: () => <button type="button">Change plan</button>,
  },
];

const rows = [
  { id: 1, name: 'Alpha', count: 10 },
  { id: 2, name: 'Bravo', count: 2 },
];

const props = {
  tableId: 'widgets',
  name: 'Widgets',
  columns,
  rows,
  rowKey: (row) => row.id,
  emptyMessage: 'None yet.',
};

function rowNames() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.cells[0].textContent);
}

describe('AdminTable', () => {
  beforeEach(() => localStorage.clear());

  it('filters, sorts numbers, and the third click returns the server order', () => {
    render(<AdminTable {...props} />);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Widgets' }), { target: { value: 'alp' } });
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Bravo')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(rowNames()).toEqual(['Alpha', 'Bravo']);

    const sortCount = screen.getByRole('button', { name: 'Sort by Count' });
    fireEvent.click(sortCount);
    expect(rowNames()).toEqual(['Bravo', 'Alpha']);
    expect(screen.getByRole('columnheader', { name: 'Count' })).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(sortCount);
    expect(rowNames()).toEqual(['Alpha', 'Bravo']);
    expect(screen.getByRole('columnheader', { name: 'Count' })).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(sortCount);
    expect(rowNames()).toEqual(['Alpha', 'Bravo']);
    expect(screen.getByRole('columnheader', { name: 'Count' })).toHaveAttribute('aria-sort', 'none');
    expect(screen.queryByRole('button', { name: 'Sort by Plan actions' })).not.toBeInTheDocument();
  });

  it('remembers the filter and the sort after the table is opened again', () => {
    const first = render(<AdminTable {...props} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Widgets' }), { target: { value: 'bra' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Count' }));
    first.unmount();

    render(<AdminTable {...props} />);
    expect(screen.getByRole('searchbox', { name: 'Filter Widgets' })).toHaveValue('bra');
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.getByText('Bravo')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Count' })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('keeps the search box when a remembered filter matches nothing, including an empty list', () => {
    render(<AdminTable {...props} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter Widgets' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No rows match this filter.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change plan' })).not.toBeInTheDocument();

    render(
      <AdminTable
        tableId="widgets"
        name="Widgets"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        emptyMessage="None yet."
      />,
    );
    expect(screen.getAllByRole('searchbox', { name: 'Filter Widgets' })[1]).toHaveValue('zzz');
    expect(screen.getAllByText('No rows match this filter.')).toHaveLength(2);
    expect(screen.queryByText('None yet.')).not.toBeInTheDocument();
  });

  it('shows the empty message, and no search box, when there is nothing and no filter', () => {
    render(
      <AdminTable
        tableId="empty"
        name="Widgets"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        emptyMessage="None yet."
      />,
    );
    expect(screen.getByText('None yet.')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });
});
