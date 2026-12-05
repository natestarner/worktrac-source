import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RoleGate from './RoleGate';
import { useAuth } from '../../context/AuthContext';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));

const PRO_VOCAB = { account: 'practice', owner: 'trainer', member: 'client', manager: 'assistant' };

function renderAs(accountRole, who) {
  useAuth.mockReturnValue({
    account: { vocab: PRO_VOCAB },
    membership: { accountRole, ownerName: 'Nate' },
  });
  return render(
    <MemoryRouter>
      <RoleGate who={who}>
        <div>the screen</div>
      </RoleGate>
    </MemoryRouter>,
  );
}

// A client reached Plan & billing and, on Shared, the Clients list by address (Pro test pass,
// 2026-12-05). The gate says "not for you" instead of showing the trainer's plan or failing a read.
describe('RoleGate', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows billing to the owner only', () => {
    renderAs('OWNER', 'owner');
    expect(screen.getByText('the screen')).toBeInTheDocument();
  });

  it('keeps a client and an assistant off billing, naming who looks after it', () => {
    renderAs('MEMBER', 'owner');
    expect(screen.queryByText('the screen')).not.toBeInTheDocument();
    expect(screen.getByText('Nate looks after the plan and billing for this practice.')).toBeInTheDocument();

    renderAs('MANAGER', 'owner');
    expect(screen.queryAllByText('the screen')).toHaveLength(0);
  });

  it('lets staff open the Clients list and keeps a client off it', () => {
    renderAs('MANAGER', 'staff');
    expect(screen.getByText('the screen')).toBeInTheDocument();
  });

  it('keeps a client off the Clients list', () => {
    renderAs('MEMBER', 'staff');
    expect(screen.queryByText('the screen')).not.toBeInTheDocument();
  });

  // useAccountAccess fails open: an old snapshot with no membership is its own household's owner.
  it('fails open for an unknown role', () => {
    useAuth.mockReturnValue({ account: {}, membership: undefined });
    render(
      <MemoryRouter>
        <RoleGate who="owner">
          <div>the screen</div>
        </RoleGate>
      </MemoryRouter>,
    );
    expect(screen.getByText('the screen')).toBeInTheDocument();
  });
});
