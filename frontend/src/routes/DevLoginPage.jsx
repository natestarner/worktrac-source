import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { listDevAccounts } from '../api/devLogin';
import { takeAfterSignIn } from '../lib/afterSignIn';
import AccountPicker from '../components/auth/AccountPicker';
import { authCardStyle, authPageStyle, errorBannerStyle } from '../components/auth/authStyles';
import Button from '../components/shared/Button';
import Card from '../components/shared/Card';

/**
 * Local development only: every seeded test login (scripts/seed-local-account.mjs) with a one-click
 * sign-in. Routed only when `import.meta.env.DEV` (App.jsx), and its API exists only under the
 * backend's `local` profile (devlogin/DevLoginController), so neither lower nor production has it.
 *
 * Signing in goes through AuthContext's establishSession like every other way into a session, so
 * what you test afterwards is the real thing. A login with two or more households gets the same
 * picker a password sign-in would.
 */
export default function DevLoginPage() {
  const { signInWithDevAccount, chooseAccount } = useAuth();
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let live = true;
    listDevAccounts()
      .then((list) => { if (live) setAccounts(list); })
      .catch((err) => {
        if (!live) return;
        setAccounts([]);
        setError(err.status === 404
          ? 'Dev sign-in is off: the backend is not running the local profile.'
          : (err.message || 'Could not load the seeded accounts.'));
      });
    return () => { live = false; };
  }, []);

  async function signIn(email) {
    setError('');
    try {
      const needsChoice = await signInWithDevAccount(email);
      if (needsChoice) {
        setChoice(needsChoice);
        return;
      }
      // The saved return path (a shared routine's link), like Sign in, so local testing follows the
      // same path as a real sign-in (Duet loop 2, round 1). /app/log when there is none.
      navigate(takeAfterSignIn());
    } catch (err) {
      setError(err.message || `Could not sign in as ${email}`);
    }
  }

  async function handleChoose(accountId) {
    setError('');
    setSubmitting(true);
    try {
      await chooseAccount(accountId, choice.selectionToken);
      navigate(takeAfterSignIn());
    } catch (err) {
      setError(err.message || 'That took too long. Pick the login again.');
      setChoice(null);
    } finally {
      setSubmitting(false);
    }
  }

  if (choice) {
    return (
      <AccountPicker
        accounts={choice.accounts}
        onChoose={handleChoose}
        onCancel={() => { setChoice(null); setError(''); }}
        cancelLabel="Back to dev sign-in"
        submitting={submitting}
        error={error}
      />
    );
  }

  return (
    <main style={authPageStyle}>
      <div style={{ ...authCardStyle, maxWidth: 560 }}>
        <title>Dev sign-in · Huddle</title>
        <h1 style={{ fontSize: 'var(--text-xl)', margin: '0 0 var(--space-2)' }}>Dev sign-in</h1>
        <p style={{ color: 'var(--color-muted)', margin: '0 0 var(--space-5)' }}>
          Local only. Seeded by <code>scripts/seed-local-account.mjs</code>; rerun it to restore them.
        </p>

        {error && <div role="alert" style={errorBannerStyle}>{error}</div>}

        {accounts === null && <p style={{ color: 'var(--color-muted)' }}>Loading the seeded accounts…</p>}

        {accounts?.length === 0 && !error && (
          <p style={{ color: 'var(--color-muted)' }}>
            No seeded accounts yet. Run <code>node scripts/seed-local-account.mjs</code>.
          </p>
        )}

        <ul data-testid="dev-login-accounts" style={{ listStyle: 'none', padding: 0, margin: 0, textAlign: 'left' }}>
          {accounts?.map((account) => (
            <li key={account.email} style={{ marginBottom: 'var(--space-3)' }}>
              <Card size="dense">
                {/* Not a SectionLabel: its small capitals turned the addresses into shouting, and an
                    email is read and typed exactly as written (loop 1). */}
                <div style={{ fontWeight: 'var(--weight-semibold)', marginBottom: 'var(--space-2)', overflowWrap: 'anywhere' }}>
                  {account.email}{account.admin ? ' · Admin' : ''}
                </div>
                {account.households.map((h) => (
                  <div key={h.accountId} style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
                    {h.name} · {h.plan} · {h.role}{h.personName ? ` · ${h.personName}` : ''}
                  </div>
                ))}
                <Button
                  variant="secondary"
                  fullWidth
                  style={{ marginTop: 'var(--space-3)' }}
                  aria-label={`Sign in as ${account.email}`}
                  onClick={() => signIn(account.email)}
                >
                  Sign in
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
