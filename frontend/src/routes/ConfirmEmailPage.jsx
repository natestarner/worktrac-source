import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { CANT_REACH } from '../api/client';
import { returningToSharedLink, takeAfterSignIn } from '../lib/afterSignIn';
import Spinner from '../components/shared/Spinner';
import { rememberSignInMethod } from '../lib/lastSignInMethod';
import SigningInOverlay from '../components/auth/SigningInOverlay';
import { useSigningIn } from '../components/auth/useSigningIn';
import { formatRestTime } from '../utils/datetime';
import { CODE_LENGTH } from '../utils/verificationCode';
import CodeInput from '../components/auth/CodeInput';
import CodeLetter from '../components/auth/CodeLetter';
import AuthScene from '../components/auth/AuthScene';
import YouPill from '../components/auth/YouPill';
import { pillIntoApp, turnSignUpPage } from '../components/auth/pillIntoApp';
import { clearPendingSignUp, keepPendingSignUp, pendingSignUp } from '../lib/pendingSignUp';
import { IconCheck } from '../components/shared/icons';

const RESEND_COOLDOWN_SECONDS = 60; // the server's own (RegistrationService)
const SAY_SENT_SECONDS = 5;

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

  // "Change email": back to sign-up with what was typed, so a mistyped address is a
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
  // `code`: it is about the code itself, so the boxes say so too and typing starts the next one.
  const [error, setError] = useState(null); // { message, code }
  // Tapping Confirm creates the account AND signs in, so it gets the same full-screen overlay an
  // Apple / Google sign-up's "Create" does, in the same words (SigningInOverlay.jsx).
  const { busy: submitting, begin, abandon: abandonAttempt } = useSigningIn();
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  // The first code left a moment ago too, so the page opens counting. By the clock, not by ticks: a phone stops those
  // while the person is in their mail.
  const [sentAt, setSentAt] = useState(() => pendingSignUp()?.at ?? Date.now());
  const [now, setNow] = useState(() => Date.now());
  const since = Math.max(0, Math.floor((now - sentAt) / 1000));
  const wait = Math.max(0, RESEND_COOLDOWN_SECONDS - since);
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
    if (wait === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [wait === 0, sentAt]); // eslint-disable-line react-hooks/exhaustive-deps -- one timer for each wait, not each second

  // This page can't function without knowing which email to confirm, so with nothing kept (the link opened
  // on another device, or long after) start registration again rather than show a dead form.
  if (!email) {
    return <Navigate to="/register" replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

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
      setError({
        message: err.status === 401 ? 'That code isn’t right. Try the newest email.' : err.message || "Couldn't confirm this code",
        code: err.message !== CANT_REACH,
      });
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
    setError({ message: "That's taking longer than it should. Please try again." });
  }

  async function handleResend() {
    setError(null);
    setResent(false);
    setResending(true);
    try {
      await resendCode({ email });
      keepPendingSignUp({ ...signUp, email, color }); // the new code starts its 15 minutes now
      setSentAt(Date.now());
      setNow(Date.now());
      setResent(true);
      // The old code stops working the moment a new one is sent -- clear it so a leftover
      // stale code can't be submitted against the new one.
      setCode('');
      setCodeError(false);
      codeInputRef.current?.focus();
    } catch (err) {
      setError({ message: err.message || "Couldn't resend the code" });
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
        <CodeLetter email={email} onChangeEmail={startOver} disabled={submitting} />

        <CodeInput
          ref={codeInputRef}
          id="verification-code"
          aria-label="Verification code"
          aria-describedby="verification-code-note"
          value={code}
          onChange={(next) => {
            setCode(next);
            setCodeError(false);
            setError(null);
          }}
          invalid={codeError || !!error?.code}
        />
        {/* Always there and always as high, so nothing below it moves when it has something to say. */}
        <div role="alert" id="verification-code-note" className={`code-note${error?.message === CANT_REACH ? ' code-note--quiet' : ''}`}>
          {error?.message ?? (codeError ? 'Enter the 6-digit code.' : '')}
        </div>

        <button type="submit" disabled={submitting} className={`btn btn-primary btn-lg btn-full pressable code-confirm${code.length < CODE_LENGTH ? ' code-confirm--early' : ''}`}>
          {submitting && <Spinner color="currentColor" />}
          {submitting ? 'Creating your account…' : 'Confirm'}
        </button>

        <div className="code-foot">
          <p>No email? Look in spam or junk.</p>
          <div className="code-again">
            <span role="status">
              {resent && since < SAY_SENT_SECONDS && (
                <span className="code-again-sent">
                  <IconCheck size={16} /> New code sent. Use the newest one.
                </span>
              )}
            </span>
            {wait > 0 ? (
              !(resent && since < SAY_SENT_SECONDS) && <span>Send a new code in {formatRestTime(wait)}</span>
            ) : (
              <button type="button" className="code-link pressable" onClick={handleResend} disabled={resending}>
                {resending ? 'Sending a new code…' : 'Send a new code'}
              </button>
            )}
          </div>
        </div>
      </form>
      </div>
    </main>
  );
}
