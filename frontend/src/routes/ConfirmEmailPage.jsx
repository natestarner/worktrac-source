import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { returningToSharedLink, takeAfterSignIn } from '../lib/afterSignIn';
import { errorBannerStyle, inputStyle, primaryButtonStyle } from '../components/auth/authStyles';
import Spinner from '../components/shared/Spinner';
import { rememberSignInMethod } from '../lib/lastSignInMethod';
import SigningInOverlay from '../components/auth/SigningInOverlay';
import { useSigningIn } from '../components/auth/useSigningIn';
import { CODE_LENGTH } from '../utils/verificationCode';
import CodeInput from '../components/auth/CodeInput';
import AuthScene from '../components/auth/AuthScene';
import YouPill from '../components/auth/YouPill';
import { pillIntoApp, turnSignUpPage } from '../components/auth/pillIntoApp';
import { clearPendingSignUp, keepPendingSignUp, pendingSignUp } from '../lib/pendingSignUp';

const RESEND_COOLDOWN_SECONDS = 60;

export default function ConfirmEmailPage() {
  const { confirmEmail, resendCode } = useAuth();
  const { deferOnboarding } = useUI();
  const navigate = useNavigate();
  const location = useLocation();
  // What was typed on the sign-up page. Kept on the device too (lib/pendingSignUp.js), for a phone that closes the app
  // while the person is reading their mail, and for a reload.
  const [signUp] = useState(() => (location.state?.email ? location.state : (pendingSignUp() ?? {})));
  const { email, color } = signUp;
  // Set when this registration came from a marketing CTA that named a paid plan -- the homepage's
  // "Go Plus", or any CTA on the trainer page (see RegisterPage). 'PLUS' | 'PRO' | null. It changes
  // two things and nothing else: where they land, and whether the first-run welcome modal waits.
  // Both plans want the same two things, so this branches on "was a plan named at all", not on
  // which one -- the billing screen already carries a card for each.
  const wantsPlan = signUp.wantsPlan ?? null;

  // "Use a different email": back to sign-up with what was typed, so a mistyped address is a
  // one-letter fix rather than a dead end. Before this the screen offered only Confirm and Resend,
  // and in the App Store app there is no browser Back button to find. Nothing needs undoing on the
  // server: no account exists until a code is confirmed, and the pending sign-up for the wrong
  // address simply expires (RegistrationService). The plan a marketing link named rides along in
  // the URL, which is where RegisterPage reads it.
  function startOver() {
    clearPendingSignUp();
    const plan = wantsPlan ? `?plan=${wantsPlan.toLowerCase()}` : '';
    turnSignUpPage({ back: true });
    navigate(`/register${plan}`, {
      replace: true,
      state: {
        fromWelcome: signUp.fromWelcome === true,
        startOver: {
          email,
          personName: signUp.personName ?? '',
          accountName: signUp.accountName ?? '',
          color,
        },
      },
    });
  }

  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [error, setError] = useState('');
  // Tapping Confirm creates the account AND signs in, so it gets the same full-screen overlay an
  // Apple / Google sign-up's "Create" does, in the same words (SigningInOverlay.jsx).
  const { busy: submitting, begin, abandon: abandonAttempt } = useSigningIn();
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [justSent, setJustSent] = useState(false);
  const codeInputRef = useRef(null);
  const formRef = useRef(null);
  // Not autoFocus, which scrolls to the box at once: a page left scrolled goes to its top smoothly (pillIntoApp.js). In
  // the layout effect, so that a phone's keyboard that is already up stays up.
  useLayoutEffect(() => codeInputRef.current?.focus({ preventScroll: true }), []);

  // The sixth digit submits, however it arrived: typed, iOS's one-time-code suggestion, or
  // pasted (1.5 test pass: nothing happened until Confirm was tapped). Only on REACHING six -- an edit
  // inside a full code does not re-submit -- and never while a confirm is already running.
  // requestSubmit() is the form's own submit, so handleSubmit and its validation run as for a tap.
  const previousCodeLength = useRef(code.length);
  useEffect(() => {
    const was = previousCodeLength.current;
    previousCodeLength.current = code.length;
    if (code.length === CODE_LENGTH && was < CODE_LENGTH && !submitting) formRef.current?.requestSubmit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reaching six digits is the trigger
  }, [code]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // This page can't function without knowing which email to confirm, so with nothing kept (the link opened
  // on another device, or long after) start registration again rather than show a dead form.
  if (!email) {
    return <Navigate to="/register" replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmedCode = code.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setCodeError(true);
      return;
    }

    const attempt = begin();
    const { isCurrent } = attempt;
    try {
      await confirmEmail({ email, code: trimmedCode, signUpKey: signUp.signUpKey, color });
      rememberSignInMethod('password'); // a password registration, now signed in
      if (isCurrent()) await attempt.settled();
      // Even when abandoned from the overlay: the account exists and the session is live, so the
      // app is the only honest place to go (same rule as a late sign-in, SigningInOverlay.jsx).
      enterApp();
    } catch (err) {
      if (isCurrent()) await attempt.settled();
      if (!isCurrent()) return;
      setError(err.message || "Couldn't confirm this code");
    } finally {
      attempt.end();
    }
  }

  // Where a just-confirmed registration lands.
  function enterApp() {
    pillIntoApp();
    if (wantsPlan) {
      // Defer BEFORE navigating: AppShell reads the gate in an effect keyed on the account, and
      // that effect runs as soon as the shell mounts. Setting it after the navigation would race
      // the modal it exists to suppress.
      deferOnboarding();
      // ?intent reports WHICH plan they named; the billing screen decides what to do with it.
      // Carried for both rather than only for Pro, so this page stays "say where they came from"
      // and the one screen that acts on it owns the behaviour. Today only 'pro' changes anything
      // there -- billing already leads with Plus, so a Plus arrival is already looking at what it
      // came for, while the Pro card is deliberately quieter and further down.
      navigate(`/app/billing?intent=${wantsPlan.toLowerCase()}`);
    } else {
      // Arrived from a routine shared by link: back to it, with the welcome held until it is added
      // (Duet loop 2, C; AppShell lifts the hold once they leave that page).
      if (returningToSharedLink()) deferOnboarding();
      navigate(takeAfterSignIn());
    }
  }

  // "Start over" on the overlay. The code may still be on its way; a late answer is handled as
  // handleSubmit says above.
  function abandon() {
    abandonAttempt();
    setError("That's taking longer than it should. Please try again.");
  }

  async function handleResend() {
    setError('');
    setJustSent(false);
    setResending(true);
    try {
      await resendCode({ email });
      keepPendingSignUp({ ...signUp, email, color }); // the new code starts its 15 minutes now
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setJustSent(true);
      // The old code stops working the moment a new one is sent -- clear it so a leftover
      // stale code can't be submitted against the new one.
      setCode('');
      setCodeError(false);
      codeInputRef.current?.focus();
    } catch (err) {
      setError(err.message || "Couldn't resend the code");
    } finally {
      setResending(false);
    }
  }

  return (
    <main
      // .code-screen: centred on a desktop, held at the top on a phone, so the keyboard opening
      // cannot move the box being typed into (index.css).
      className="auth-page auth-page--you code-screen"
    >
      <AuthScene withLogo />
      {submitting && (
        <SigningInOverlay label="Creating your account…" onAbandon={abandon} quiet />
      )}
      <div className="auth-card">
      <YouPill name={signUp.personName ?? ''} color={color ?? 'terracotta'} />
      <form ref={formRef} onSubmit={handleSubmit} className="auth-sheet">
        <h1 className="auth-form-title">Check your email</h1>
        <title>Check your email · Huddle</title>
        <div className="code-sent-to" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', textAlign: 'center' }}>
          Enter the 6-digit code we sent to {email}. Not there? Check your spam or junk folder.
        </div>

        {error && (
          <div role="alert" style={errorBannerStyle}>
            {error}
          </div>
        )}

        <label htmlFor="verification-code" style={labelStyle}>Verification code</label>
        <CodeInput
          ref={codeInputRef}
          id="verification-code"
          value={code}
          onChange={(next) => {
            setCode(next);
            if (codeError) setCodeError(false);
          }}
          invalid={codeError}
          style={inputStyle}
        />
        {codeError && <div style={fieldErrorStyle}>Enter the 6-digit code.</div>}

        <button type="submit" disabled={submitting} className="btn btn-primary btn-lg btn-full pressable" style={primaryButtonStyle}>
          {submitting ? 'Creating your account…' : 'Confirm'}
        </button>

        <div className="code-links">
        <button
          type="button"
          onClick={handleResend}
          disabled={resending || cooldown > 0}
          style={{
            position: 'relative',
            width: '100%',
            minHeight: 44,
            padding: 'var(--space-3)',
            background: 'transparent',
            color: resending || cooldown > 0 ? 'var(--color-muted)' : 'var(--color-accent-text)',
            border: 'none',
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--weight-semibold)',
            cursor: resending || cooldown > 0 ? 'default' : 'pointer',
          }}
        >
          <span style={{ visibility: resending ? 'hidden' : undefined }}>
            {cooldown > 0 ? `Resend code (${cooldown}s)` : 'Resend code'}
          </span>
          {resending && (
            <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Spinner color="var(--color-muted)" />
            </span>
          )}
        </button>

        {/* Quieter than Resend: most people typed the address right. Muted text, not accent, so
            the two actions read as "the usual fix" and "the other one". */}
        <button
          type="button"
          onClick={startOver}
          disabled={submitting}
          className="pressable"
          style={{
            width: '100%',
            minHeight: 44,
            padding: 'var(--space-3)',
            background: 'transparent',
            color: 'var(--color-muted)',
            border: 'none',
            fontSize: 'var(--text-sm)',
            cursor: 'pointer',
          }}
        >
          Use a different email
        </button>
        </div>
        {justSent && cooldown > 0 && (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-muted)', textAlign: 'center', marginTop: 'var(--space-2)' }}>
            New code sent.
          </div>
        )}
      </form>
      </div>
    </main>
  );
}

const labelStyle = {
  display: 'block',
  fontSize: 'var(--text-xs)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--color-muted)',
  textTransform: 'uppercase',
  letterSpacing: 'var(--tracking-label)',
  marginBottom: 'var(--space-1)',
};

const fieldErrorStyle = {
  fontSize: 'var(--text-xs)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--color-danger)',
  marginBottom: 'var(--space-4)',
};
