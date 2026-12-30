import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RegisterPage from './RegisterPage';
import { useAuth } from '../context/AuthContext';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../context/UIContext', () => ({ useUI: () => ({ deferOnboarding: vi.fn() }) }));

function renderPage(initialEntry = '/register') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <RegisterPage />
    </MemoryRouter>,
  );
}

describe('RegisterPage validation', () => {
  let register;

  beforeEach(() => {
    vi.clearAllMocks();
    register = vi.fn().mockResolvedValue({ email: 'alex@example.com', signUpKey: 'key-1' });
    useAuth.mockReturnValue({ register });
  });

  it('says what is wrong with a mistyped email in its own words, not in the browser\u2019s bubble', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@' } });
    const button = screen.getByRole('button', { name: 'Create account' });
    expect(button.closest('form')).toHaveAttribute('novalidate');
    fireEvent.click(button);
    expect(await screen.findByText(/^Check your email address\./)).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });

  it('shows inline errors and does not submit when required fields are blank', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters.')).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });

  // Nate, 2026-12-30: "I don't like that the whole gradient/background changes color when you are selecting".
  it('puts the picked color on the pill and its dot, and on nothing behind them', () => {
    renderPage();
    const behind = () => ['.auth-page', '.auth-card', '.you', '.auth-sheet'].map((part) => document.querySelector(part).cloneNode(false).outerHTML);
    const [page, pill] = [behind(), document.querySelector('[data-you-pill]').outerHTML];
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }));
    expect(document.querySelector('[data-you-pill]').outerHTML).not.toBe(pill);
    expect(behind()).toEqual(page);
  });

  // Nate, 2026-12-30: the colors are "part of the form instead of directly under the pill".
  it('asks for a color right under the name, with one already picked', () => {
    renderPage();
    const colors = screen.getByRole('group', { name: 'Your color' });
    const follows = (x, y) => Boolean(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(colors.closest('form')).not.toBeNull();
    expect(follows(screen.getByPlaceholderText('e.g. Alex'), colors)).toBe(true);
    expect(follows(colors, screen.getByPlaceholderText('you@example.com'))).toBe(true);
    expect(within(colors).getAllByRole('button', { pressed: true })).toHaveLength(1);

    // A tap that took the focus from the name would close the phone's keyboard and move the page.
    expect(fireEvent.mouseDown(within(colors).getByRole('button', { name: 'Teal' }))).toBe(false);
  });

  it('clears a field error once the user types', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Alex' } });
    expect(screen.queryByText('Enter your name.')).not.toBeInTheDocument();
  });

  it('registers then navigates to /confirm-email with the email in state, not /app/log', async () => {
    renderPage();

    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'alex@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(register).toHaveBeenCalledWith({
        accountName: '',
        email: 'alex@example.com',
        password: 'password123',
        personName: 'Alex',
      }),
    );
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/confirm-email', {
        state: expect.objectContaining({ email: 'alex@example.com', signUpKey: 'key-1', wantsPlan: null }),
      }),
    );
  });

  // marketing/index.html's "Go Plus" button links to /register?plan=plus. The parameter is a hint
  // about where to land after confirming an email -- it grants nothing, so anything other than the
  // exact value is ignored rather than treated as intent.
  it('carries ?plan=plus through to confirm-email so the household lands on billing', async () => {
    renderPage('/register?plan=plus');

    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'alex@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/confirm-email', {
        state: expect.objectContaining({ email: 'alex@example.com', wantsPlan: 'PLUS' }),
      }),
    );
  });

  // ⚠️ This is the case that was broken in production. marketing/for-trainers.html's three CTAs all
  // link to /register?plan=pro, and this page understood only 'plus' -- so every trainer who
  // clicked one was treated as having named no plan at all and dropped on Log, while a family
  // clicking "Go Plus" was carried to billing. Nothing threw and nothing 404'd; the param was
  // simply read as absent, which is why it survived a page that otherwise had e2e coverage
  // asserting the links carried plan=pro.
  it('carries ?plan=pro through to confirm-email so a trainer lands on billing', async () => {
    renderPage('/register?plan=pro');

    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Sam' } });
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'sam@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/confirm-email', {
        state: expect.objectContaining({ email: 'sam@example.com', wantsPlan: 'PRO' }),
      }),
    );
  });

  // ⚠️ THE BUG: a trainer arriving from for-trainers.html saw "household" throughout this page --
  // the heading, the field label, the button -- and a client they later invited read it back in
  // their OWN invite email, because a blank field fell through to RegistrationService's
  // `personName + "'s Household"` default regardless of intent. Every literal "household" on this
  // page must flip to "account" for a Pro-intent arrival, and a blank field must submit this
  // page's OWN default rather than leaving it for the backend to household-flavor.
  describe('a Pro-intent arrival (?plan=pro) never says "household"', () => {
    it('relabels the heading, the field, the button and the legal line', () => {
      renderPage('/register?plan=pro');

      expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
      expect(screen.getByLabelText('Account name (optional)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();
      expect(screen.getByText(/By creating an account, you agree to our/)).toBeInTheDocument();

      expect(screen.queryByText(/household/i)).not.toBeInTheDocument();
      // A trainer read about kids and training partners (Duet, 2026-12-25).
      expect(screen.getByText(/Add each client inside the app/)).toBeInTheDocument();
      expect(screen.queryByText(/Kids/)).not.toBeInTheDocument();
    });

    it('previews and then SENDS its own default, rather than falling through to the household one', async () => {
      renderPage('/register?plan=pro');

      const accountField = screen.getByLabelText('Account name (optional)');
      expect(accountField).toHaveAttribute('placeholder', 'We’ll name it after you');

      fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Sam' } });
      expect(accountField).toHaveAttribute('placeholder', "Defaults to “Sam's Account”");

      fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'sam@example.com' } });
      fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

      await waitFor(() =>
        expect(register).toHaveBeenCalledWith({
          accountName: "Sam's Account",
          email: 'sam@example.com',
          password: 'password123',
          personName: 'Sam',
        }),
      );
    });

    // Typing a real name still wins over the computed default -- this page only fills the gap a
    // blank field would otherwise leave for the backend.
    it('still sends a typed account name untouched', async () => {
      renderPage('/register?plan=pro');

      fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Sam' } });
      fireEvent.change(screen.getByLabelText('Account name (optional)'), { target: { value: 'Iron Peak Training' } });
      fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'sam@example.com' } });
      fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

      await waitFor(() =>
        expect(register).toHaveBeenCalledWith(
          expect.objectContaining({ accountName: 'Iron Peak Training' }),
        ),
      );
    });
  });

  // Everybody else: name, email and password (Nate, 2026-12-27: "Only the shorter form"). The server names the
  // household after them, and Profile renames it.
  it.each(['/register', '/register?plan=plus'])('asks only for a name, an email and a password (%s)', (entry) => {
    renderPage(entry);

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    expect(screen.queryByLabelText(/Household name|Account name/)).not.toBeInTheDocument();
    expect(screen.getByText('Work out on your own or with your family.')).toBeInTheDocument();
    expect(screen.getByText(/Invited by someone\?/)).toBeInTheDocument();
  });

  it('from the welcome screen, has a way back there', () => {
    renderPage({ pathname: '/register', state: { fromWelcome: true } });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(mockNavigate).toHaveBeenCalledWith('/welcome');
  });

  it('ignores a plan parameter that names neither paid plan', async () => {
    renderPage('/register?plan=PLUS&plan=enterprise');

    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'alex@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/confirm-email', {
        state: expect.objectContaining({ email: 'alex@example.com', wantsPlan: null }),
      }),
    );
  });

  // The lookup key comes straight off a URL, so it must not reach Object.prototype. Against a
  // plain object literal `?plan=toString` resolves to an inherited function -- truthy, and so read
  // as a named plan, sending someone who named nothing to billing. It grants nothing either way,
  // but "a query string can pick a member off Object.prototype" is worth never relying on.
  it.each(['toString', 'constructor', 'valueOf', 'hasOwnProperty'])(
    'does not read ?plan=%s as a named plan',
    async (key) => {
      renderPage(`/register?plan=${key}`);

      fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Alex' } });
      fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'alex@example.com' } });
      fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/confirm-email', {
          state: expect.objectContaining({ email: 'alex@example.com', wantsPlan: null }),
        }),
      );
    },
  );

  // Registration previously made no mention of Terms/Privacy at all -- the point someone most
  // needs them, since it's the moment they're agreeing to something.
  it('links to Terms and Privacy Policy, each opening in a new tab', () => {
    renderPage();

    const terms = screen.getByRole('link', { name: 'Terms' });
    expect(terms).toHaveAttribute('href', 'https://huddle.fitness/terms.html');
    expect(terms).toHaveAttribute('target', '_blank');

    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      'https://huddle.fitness/privacy.html',
    );
  });

  // Every field must be reachable by its visible label: tapping the label focuses the input on an
  // iPad, and a screen reader announces a named field instead of an anonymous one. Only LoginPage
  // wired htmlFor/id before this; the other four auth pages had labels that pointed at nothing.
  it('associates every label with its input', () => {
    renderPage();

    expect(screen.getByLabelText('Your name')).toBe(screen.getByPlaceholderText('e.g. Alex'));
    expect(screen.getByLabelText('Email')).toBe(screen.getByPlaceholderText('you@example.com'));
    expect(screen.getByLabelText('Password')).toBe(screen.getByPlaceholderText('At least 8 characters'));
  });

  it('shows the server error banner and does not navigate when register fails', async () => {
    register.mockRejectedValue(new Error('An account with that email already exists'));
    renderPage();

    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'dupe@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('An account with that email already exists')).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

// The confirm screen's "Use a different email" returns here with what was typed, so fixing an
// address is a one-letter edit. The password is never carried, and is the one field left blank.
describe('RegisterPage — coming back from the confirm screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ register: vi.fn().mockResolvedValue({}) });
  });

  it('fills the form back in, except the password', () => {
    renderPage({
      pathname: '/register',
      search: '?plan=pro',
      state: { startOver: { email: 'alx@example.com', personName: 'Alex', accountName: 'The Crew' } },
    });
    expect(screen.getByPlaceholderText('e.g. Alex')).toHaveValue('Alex');
    expect(screen.getByPlaceholderText('you@example.com')).toHaveValue('alx@example.com');
    expect(screen.getByDisplayValue('The Crew')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('At least 8 characters')).toHaveValue('');
  });

  it('hands the confirm screen what it needs to come back', async () => {
    renderPage('/register');
    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: ' Alex ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Violet' }));
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'alex@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/confirm-email', {
        state: { email: 'alex@example.com', wantsPlan: null, fromWelcome: false, personName: 'Alex', accountName: '', color: 'violet' },
      }),
    );
  });

  // The pill in the app is the one filled in here (Nate, 2026-12-30).
  it('shows the name on their pill as it is typed, and never keeps the password', async () => {
    renderPage('/register');
    const pill = () => document.querySelector('[data-you-pill]').textContent;
    expect(pill()).toBe('You');
    fireEvent.change(screen.getByPlaceholderText('e.g. Alex'), { target: { value: 'Mia' } });
    expect(pill()).toBe('MMia');
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'mia@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), { target: { value: 'secret-words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(localStorage.getItem('huddle-pending-sign-up')).toContain('mia@example.com'));
    expect(localStorage.getItem('huddle-pending-sign-up')).not.toContain('secret-words');
  });
});
