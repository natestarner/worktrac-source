import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import AccountPicker from '../components/auth/AccountPicker';
import SigningInOverlay from '../components/auth/SigningInOverlay';
import { useSigningIn } from '../components/auth/useSigningIn';
import {
  errorBannerStyle,
  fieldLabelStyle,
  successBannerStyle,
} from '../components/auth/authStyles';
import AnimatedLockup from '../components/auth/AnimatedLockup';
import SocialSignIn from '../components/auth/SocialSignIn';
import { pillIntoApp } from '../components/auth/pillIntoApp';
import YouPill from '../components/auth/YouPill';
import { useYou } from '../components/auth/useYou';
import { rememberSignInMethod } from '../lib/lastSignInMethod';
import { takeAfterSignIn } from '../lib/afterSignIn';
import PasswordInput from '../components/shared/PasswordInput';
import AuthScene from '../components/auth/AuthScene';

export default function LoginPage() {
  const { login, chooseAccount } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Set only when this credential belongs to two or more households. Holds the five-minute
  // selection token.
  //
  // ⚠️ COMPONENT STATE, deliberately -- not a route, not router state, not storage. A selection
  // token is a credential; router state survives in history and storage survives a reload, and
  // this one should exist for exactly as long as the picker is on screen. A /choose-household
  // route would also be meaningless when reached without it. See api/client.js's bearerOverride
  // for the same argument one layer down.
  const [choice, setChoice] = useState(null);
  // { back } while a new person signing up with Apple / Google is giving their name: the password form
  // steps aside so the screen asks one thing at a time.
  const [signingUp, setSigningUp] = useState(null);
  const you = useYou();
  const successMessage = location.state?.message;

  // The password sign-in's "Signing you in…" overlay -- the same one, with the same three exits and
  // the same minimum time on screen, as Apple / Google beside it (SigningInOverlay.jsx). The
  // household picker below deliberately keeps its own button spinner: the overlay has already come
  // down by the time it shows, exactly as it has for an Apple / Google sign-in that reaches it.
  const { busy: signingIn, begin, abandon: abandonAttempt } = useSigningIn();

  async function handleSubmit(e) {
    e.preventDefault();
    const attempt = begin();
    const { isCurrent } = attempt;
    setError('');
    try {
      const needsChoice = await login(email, password);
      // The password worked, so it -- not Apple or Google -- is what this device used last.
      rememberSignInMethod('password');
      if (isCurrent()) await attempt.settled();
      if (!isCurrent()) {
        // Abandoned from the overlay, then it landed anyway. With no choice to make the session is
        // live (AuthContext has switched), so the app is the only honest place to go. A picker
        // nobody is waiting for is dropped; signing in again shows it.
        if (!needsChoice) navigate(takeAfterSignIn());
        return;
      }
      if (needsChoice) {
        // Nothing has been signed in and nothing torn down -- whatever session this device already
        // had is still intact, so abandoning the picker costs nothing.
        setChoice(needsChoice);
        return;
      }
      navigate(takeAfterSignIn());
    } catch (err) {
      if (isCurrent()) await attempt.settled();
      if (!isCurrent()) return;
      setError(err.message || "Couldn't sign in");
    } finally {
      attempt.end();
    }
  }

  // "Start over" on the overlay: stop waiting for an attempt that has run past anything legitimate.
  // The request may still be in flight; a late answer is handled as handleSubmit says above.
  function abandon() {
    abandonAttempt();
    setError("That's taking longer than it should. Please try again.");
  }

  async function handleChoose(accountId) {
    setError('');
    setSubmitting(true);
    try {
      await chooseAccount(accountId, choice.selectionToken);
      navigate(takeAfterSignIn());
    } catch (err) {
      // The overwhelmingly likely failure is an expired selection token -- five minutes is short
      // on purpose. Say what to do rather than what went wrong.
      setError(err.message || 'That took too long. Sign in again to pick a household.');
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
        submitting={submitting}
        error={error}
      />
    );
  }

  return (
    <main className={`auth-page${signingUp ? ' auth-page--you' : ''}`}>
      <AuthScene withLogo={!!signingUp} />
      {signingIn && <SigningInOverlay label="Signing you in…" onAbandon={abandon} />}
      {/* The card is a wrapper, not the form: the Apple / Google block below is a sibling of the
          password form because its sign-up step is a form of its own (forms can't nest). */}
      <div className={`auth-card${signingUp ? '' : ' auth-card--centered'}`}>
        {signingUp && <YouPill {...you} onColor={(color) => you.change({ color })} onBack={signingUp.back} />}
        <div className={signingUp ? 'auth-sheet' : undefined}>
        {!signingUp && <AnimatedLockup width={216} className="auth-logo auth-logo--sign-in" />}

        {/* No visible title on this page -- the lockup above is the branding. A screen reader
            still needs to know which screen it landed on, and axe's page-has-heading-one flagged
            its absence. */}
        <h1 className="sr-only">Sign in</h1>
        <title>Sign in · Huddle</title>

        {!signingUp && (
        <form onSubmit={handleSubmit}>

        {successMessage && (
          <div role="status" style={successBannerStyle}>
            {successMessage}
          </div>
        )}

        {error && (
          <div role="alert" style={errorBannerStyle}>
            {error}
          </div>
        )}

        {/* This page had no labels at all, only placeholders -- which vanish the moment you
            start typing, and leave a screen reader announcing an unlabelled field. Now the label
            names each field and a placeholder only gives an example, as on Sign up: "Email" under
            an EMAIL label said the same thing twice (1.5 test pass). Tests find them by label. */}
        <div style={{ textAlign: 'left', marginBottom: 'var(--space-3)' }}>
          <label htmlFor="email" style={fieldLabelStyle}>
            Email
          </label>
          <input
            type="email"
            id="email"
            name="email"
            autoComplete="username"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input"
          />
        </div>
        <div style={{ textAlign: 'left', marginBottom: 'var(--space-2)' }}>
          <label htmlFor="password" style={fieldLabelStyle}>
            Password
          </label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input"
          />
        </div>

        <div style={{ textAlign: 'right', marginBottom: 'var(--space-4)' }}>
          <Link to="/forgot-password" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
            Forgot password?
          </Link>
        </div>

        {/* No spinner of its own any more: the overlay covers the screen while this is disabled. */}
        <button type="submit" disabled={signingIn} className="btn btn-primary btn-lg btn-full pressable">
          Sign in
        </button>

        </form>
        )}

        <SocialSignIn
          onSignedIn={() => { pillIntoApp(); navigate(takeAfterSignIn()); }}
          onNeedsChoice={setChoice}
          onSignUpStep={setSigningUp}
          you={you}
        />

        {!signingUp && (
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 'var(--space-5)' }}>
            {/* "Sign up", the usual partner of "Sign in" (2026-11-11). Not "with email": the sign-up
                page offers Apple and Google too, and the buttons above already sign a new person up. */}
            New to Huddle?{' '}
            <Link to="/register" style={{ color: 'var(--color-accent-text)', fontWeight: 'var(--weight-semibold)' }}>
              Sign up
            </Link>
          </div>
        )}

        {/* Local dev only: the one-tap sign-in to the seeded logins (DevLoginPage, a route that
            exists only in a dev build too). import.meta.env.DEV is false in every built bundle, so
            lower, production and the App Store app never show it; this is a build mode, not a
            connectivity branch. */}
        {import.meta.env.DEV && !signingUp && (
          <div style={{ fontSize: 'var(--text-sm)', marginTop: 'var(--space-3)' }}>
            <Link to="/dev-login" style={{ color: 'var(--color-muted)' }}>
              Developer sign-in
            </Link>
          </div>
        )}
        </div>
      </div>
    </main>
  );
}
