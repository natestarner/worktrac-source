import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileTab from './ProfileTab';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { renameAccount } from '../../api/account';

const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
// The list itself has its own tests (PeopleSection.test.jsx). Here: whether ProfileTab shows it at
// all, and what it tells it about the viewer.
const peopleSectionProps = vi.fn();
vi.mock('./PeopleSection', () => ({
  default: (props) => {
    peopleSectionProps(props);
    return <div data-testid="people-section">{props.people.map((p) => p.name).join(', ')}</div>;
  },
}));
vi.mock('../../api/account', async (importOriginal) => ({ ...(await importOriginal()), renameAccount: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
// Not loaded yet: every component renders exactly what it did before sign in with Apple/Google.
vi.mock('../../hooks/useSignInMethods', () => ({ useSignInMethods: () => ({ data: undefined }) }));
vi.mock('./SignInMethodsSection', () => ({ default: () => null }));
// The dialog has its own tests (ChangeEmailModal.test.jsx). Here: that the Email row opens it.
vi.mock('./ChangeEmailModal', () => ({
  default: ({ isNotOwner }) => <div role="dialog" aria-label="Change your email" data-not-owner={String(!!isNotOwner)} />,
}));

describe('ProfileTab', () => {
  let refreshPeople;
  let openConfirm;

  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    refreshPeople = vi.fn().mockResolvedValue();
    openConfirm = vi.fn((message, onConfirm) => onConfirm());
    useUI.mockReturnValue({ openConfirm });
    useAuth.mockReturnValue({
      user: { id: 1, email: 'nate@example.com' },
      account: { id: 1, name: "The Starners' household", defaultUnit: 'lb' },
      people: [
        { id: 1, name: 'Nate', isPrimary: true },
        { id: 2, name: 'Samuel', isPrimary: false },
      ],
      refreshPeople,
    });
  });

  it('shows the account owner, household name, and email', () => {
    render(<ProfileTab />);

    expect(screen.getByText("The Starners' household")).toBeInTheDocument();
    expect(screen.getByText('nate@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('Nate').length).toBeGreaterThan(0);
  });

  it('lets the owner rename the household, and shows the new name', async () => {
    renameAccount.mockResolvedValue();
    render(<ProfileTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename household' }));
    const name = screen.getByLabelText('Name');
    expect(name).toHaveValue("The Starners' household");
    fireEvent.change(name, { target: { value: '  Team Starner ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(renameAccount).toHaveBeenCalledWith('Team Starner');
    expect(refreshPeople).toHaveBeenCalled();
  });

  it('lets the owner change their own name and color beside them, as a member can', () => {
    render(<ProfileTab />);

    expect(screen.getByRole('button', { name: 'Change color' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change name' }));
    expect(screen.getByRole('dialog', { name: 'Nate' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Nate');
  });

  it('shows the role as Account owner', () => {
    render(<ProfileTab />);

    expect(screen.getByText('Role')).toBeInTheDocument();
    expect(screen.getByText('Account owner')).toBeInTheDocument();
  });

  it('lists everyone on the account in the People list, as the owner', () => {
    render(<ProfileTab />);

    expect(screen.getByTestId('people-section')).toHaveTextContent('Nate, Samuel');
    const props = peopleSectionProps.mock.calls.at(-1)[0];
    expect(props.isOwner).toBe(true);
    expect(props.refreshPeople).toBe(refreshPeople);
  });

  it('navigates back when Back is clicked and there is somewhere to go back to', () => {
    window.history.replaceState({ idx: 2 }, '');
    render(<ProfileTab />);

    fireEvent.click(screen.getByRole('button', { name: /Back/ }));

    expect(navigate).toHaveBeenCalledWith(-1);
    window.history.replaceState(null, '');
  });

  // Opened straight onto Profile (the app relaunching where iOS killed it): navigate(-1) would do
  // nothing, so Back goes to Log.
  it('goes to Log when Profile is the first screen in history', () => {
    window.history.replaceState(null, '');
    render(<ProfileTab />);

    fireEvent.click(screen.getByRole('button', { name: /Back/ }));

    expect(navigate).toHaveBeenCalledWith('/app/log', { replace: true });
  });

  it('disables Delete account while offline', () => {
    render(<ProfileTab />);

    act(() => onlineManager.setOnline(false));

    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();

    onlineManager.setOnline(true);
  });

  it("offers to change the login's own email from the Email row", () => {
    render(<ProfileTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));

    expect(screen.getByRole('dialog', { name: 'Change your email' })).toBeInTheDocument();
  });

  it('disables Change email while offline: confirming mints a session', () => {
    render(<ProfileTab />);

    act(() => onlineManager.setOnline(false));

    expect(screen.getByRole('button', { name: 'Change email' })).toBeDisabled();

    onlineManager.setOnline(true);
  });

  // A member's Profile is a different screen, not the owner's with pieces greyed out. Household
  // management is MANAGE_PEOPLE / DELETE_ACCOUNT and unreachable for them, so it is hidden --
  // disabling is for something you could do under other circumstances.
  describe('as a member', () => {
    beforeEach(() => {
      useAuth.mockReturnValue({
        user: { id: 9, email: 'sam@example.com' },
        account: { id: 1, name: "The Starners' household", defaultUnit: 'lb' },
        membership: { accountRole: 'MEMBER', personId: 2, membersSeeEveryone: true },
        people: [
          { id: 1, name: 'Nate', isPrimary: true },
          { id: 2, name: 'Samuel', isPrimary: false },
        ],
        refreshPeople,
      });
    });

    // "Account owner" over the member's OWN email describes somebody else -- the bug this variant
    // exists to fix.
    it("shows their own identity, not the account owner's", () => {
      render(<ProfileTab />);

      expect(screen.getByText('You')).toBeInTheDocument();
      expect(screen.queryByText('Account owner')).not.toBeInTheDocument();
      expect(screen.getByText('Samuel')).toBeInTheDocument();
      expect(screen.getByText('sam@example.com')).toBeInTheDocument();
    });

    // Every role changes its OWN sign-in email (CHANGE_OWN_EMAIL), like its own password.
    it('can change their own email too', () => {
      render(<ProfileTab />);

      fireEvent.click(screen.getByRole('button', { name: 'Change email' }));

      expect(screen.getByRole('dialog', { name: 'Change your email' })).toHaveAttribute('data-not-owner', 'true');
    });

    it('shows the role as Member', () => {
      render(<ProfileTab />);

      expect(screen.getByText('Role')).toBeInTheDocument();
      expect(screen.getByText('Member')).toBeInTheDocument();
    });

    it('hides the household roster and every control on it', () => {
      render(<ProfileTab />);

      expect(screen.queryByTestId('people-section')).not.toBeInTheDocument();
    });

    it('hides the danger zone entirely', () => {
      render(<ProfileTab />);

      expect(screen.queryByText('Danger zone')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    });
  });

  // A MANAGER: manages people (adds, renames) but is not the account owner, may not edit the
  // owner's own person, remove anyone, or delete the account.
  describe('as a trusted member', () => {
    beforeEach(() => {
      useAuth.mockReturnValue({
        user: { id: 2, email: 'jess@example.com' },
        account: { id: 1, name: "The Starners' household", defaultUnit: 'lb' },
        people: [
          { id: 1, name: 'Nate', isPrimary: true },
          { id: 2, name: 'Jess', isPrimary: false },
          { id: 3, name: 'Leo', isPrimary: false },
        ],
        membership: {
          accountRole: 'MANAGER', personId: 2, membersSeeEveryone: true, ownerName: 'Nate', ownerPersonId: 1,
        },
        refreshPeople,
      });
    });

    it('shows their own identity and role, and who owns the household', () => {
      render(<ProfileTab />);
      expect(screen.getByText('You')).toBeInTheDocument();
      expect(screen.queryByText('Account owner')).not.toBeInTheDocument();
      expect(screen.getByText('Trusted member')).toBeInTheDocument();
      expect(screen.getByText(/They cannot see or set your password/)).toBeInTheDocument();
    });

    // The list decides each control from these two answers (PeopleSection.test.jsx covers what
    // it does with them): not the owner, and able to write everyone but the owner's own person.
    it('sees the People list as a non-owner who can edit everyone but the owner', () => {
      render(<ProfileTab />);
      const props = peopleSectionProps.mock.calls.at(-1)[0];
      expect(props.isOwner).toBe(false);
      expect(props.canWritePerson(1)).toBe(false);
      expect(props.canWritePerson(2)).toBe(true);
      expect(props.canWritePerson(3)).toBe(true);
    });

    it('never sees the Danger zone', () => {
      render(<ProfileTab />);
      expect(screen.queryByText('Danger zone')).not.toBeInTheDocument();
    });
  });
});
