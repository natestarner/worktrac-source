import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlusLock from './PlusLock';
import { queryKeys } from '../../api/queryKeys';
import { useBillingChannel } from '../../hooks/useBillingChannel';
import { renderWithQuery } from '../../test/queryWrapper';
import Whereabouts from '../../test/Whereabouts';

vi.mock('../../hooks/useBillingChannel', () => ({ useBillingChannel: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people: [{ id: 1 }, { id: 2 }] }) }));
vi.mock('../../lib/liveSession', () => ({ fetchLiveSession: () => new Promise(() => {}) }));

const tree = (
  <MemoryRouter initialEntries={['/app/settings/data']}>
    <PlusLock label="Import data" feature="import" />
    <Whereabouts />
  </MemoryRouter>
);
beforeEach(() => useBillingChannel.mockReturnValue('embedded'));

describe('PlusLock', () => {
  it('names the feature, and leads to the plan with it first', () => {
    renderWithQuery(tree);
    fireEvent.click(screen.getByRole('link', { name: 'Import data Unlock with Plus' }));
    const { pathname, state } = JSON.parse(screen.getByTestId('whereabouts').textContent);
    expect(pathname).toBe('/app/billing');
    expect(state).toEqual({ feature: 'import', from: { path: '/app/settings/data' } });
  });

  // Nate, 2026-12-30: never in the way, and nothing during a workout. Anyone's: the phone is shared.
  it('has nothing to tap while anyone here is working out', async () => {
    const { queryClient } = renderWithQuery(tree);
    queryClient.setQueryData(queryKeys.liveSession(2), { id: 5, startedAt: '2026-12-30T10:00:00Z' });
    expect(await screen.findByText('Part of Plus')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('has nothing to tap where nothing is sold', () => {
    useBillingChannel.mockReturnValue('none');
    renderWithQuery(tree);
    expect(screen.getByText('Part of Plus')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
