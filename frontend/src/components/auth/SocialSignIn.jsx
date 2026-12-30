import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import ProviderButtons from './ProviderButtons';
import YouColors from './YouColors';
import SigningInOverlay from './SigningInOverlay';
import { useSigningIn } from './useSigningIn';
import { availableSignInProviders } from '../../lib/native';

export { SIGNING_IN_ESCAPE_MS, SIGNING_IN_MIN_MS, SIGNING_IN_SLOW_MS } from './useSigningIn';
import {
  describeSignInMethods,
  lastSignInMethod,
  rememberSignInMethod,
  usedSignInMethods,
} from '../../lib/lastSignInMethod';
import LegalLinks from '../shared/LegalLinks';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { errorBannerStyle, fieldLabelStyle } from './authStyles';

/**
 * "Continue with Apple / Google" on the Login and Register pages, and everything after the
 * provider answers: signing in, the household picker, or -- for somebody new -- asking their name.
 *
 * Props:
 * - `onSignedIn()`: a session is live (navigate into the app).
 * - `onNeedsChoice({ accounts, selectionToken })`: two or more households; the page shows the same
 *   AccountPicker a password sign-in does.
 * - `onSignUpStep(step)`: the name step is on screen (`{ back }`, its way out) or no longer (null), so the page can
 *   put the pill over it (YouPill.jsx) and hide its password form. Rendered OUTSIDE that form: the name step is a form of its own, and forms can't
 *   nest (Enter would submit the wrong one).
 * - `you`: the name and color on that pill (useYou.js). The name step's field is this name.
 * - `asksAccountName`: a trainer (a Pro link) also names the account, because their clients read it in
 *   the invitation; left blank it becomes "{name}'s Account". Nobody else is asked: the server names it
 *   "{name}'s Household", and Profile changes it.
 * - `onEmail`: the welcome screen, where email is the last button of the set and there is no password
 *   form above for an "or" to divide from.
 *
 * The two other answers the server gives are shown here, in words the person can act on:
 * an existing login with this email ("sign in with your password, then connect it in Profile"),
 * and SIGN_UP_REQUIRED, which swaps the buttons for a short name form and resubmits the SAME token.
 *
 * Online-only by nature, like the password form beside it: signing in mints a session and there is
 * nothing to queue. Offline the provider's sheet or the request fails and the message says so; no
 * connectivity branch (resilience.md's register, "Signing in with Apple or Google").
 */
export default function SocialSignIn({
  onSignedIn, onNeedsChoice, onSignUpStep, onEmail, asksAccountName = false, askWhenNothingKnown = true, you,
}) {
  const { signInWithIdToken } = useAuth();
  // { message, code? } or null. `code` is a provider's own failure code, shown small for support.
  const [error, setError] = useState(null);
  // `busy` shows the overlay and nothing else does. Starting an attempt, or abandoning one from the
  // overlay, moves the current attempt on, and one that is no longer current never touches this
  // screen's state again (see finish()).
  const { busy, begin, abandon: abandonAttempt } = useSigningIn();
  // { provider, token } while a new person is giving their name. Component state on purpose: the
  // ID token is a credential and must not outlive this screen (same argument as the selection
  // token in LoginPage).
  const [signUp, setSignUp] = useState(null);

  if (availableSignInProviders().length === 0 && !onEmail) return null;

  // Never rejects: every outcome lands in the catch, so a caller may fire and forget it.
  async function finish(provider, token, details) {
    const attempt = begin();
    const { isCurrent } = attempt;
    setError(null);
    try {
      const choice = await signInWithIdToken(provider, { idToken: token.idToken, nonce: token.nonce, ...details });
      // The server accepted this provider for this person (signed in, or a household to pick), so it
      // is the button to point at next time -- even if the attempt was abandoned meanwhile.
      rememberSignInMethod(provider);
      if (isCurrent()) await attempt.settled();
      if (!isCurrent()) {
        // Abandoned from the overlay, then it landed anyway. With no choice to make the session is
        // already live (AuthContext has switched), so the app is the only honest place to go. A
        // household picker nobody is waiting for is just dropped; signing in again shows it.
        if (!choice) onSignedIn();
        return;
      }
      setSignUp(null);
      if (choice) onNeedsChoice(choice);
      else onSignedIn();
    } catch (err) {
      if (isCurrent()) await attempt.settled();
      if (!isCurrent()) return;
      if (err?.code === 'SIGN_UP_REQUIRED') {
        setSignUp({ provider, token });
        if (!you.name.trim()) you.change({ name: token.givenName ?? '' });
        onSignUpStep?.({ back: leaveSignUp });
        window.scrollTo(0, 0); // from the foot of a sign-in form, the pill would be off the top
      } else {
        setSignUp(null);
        onSignUpStep?.(null);
        setError({ message: err?.message || "Couldn't sign you in. Please try again." });
      }
    } finally {
      attempt.end();
    }
  }

  function leaveSignUp() {
    setSignUp(null);
    setError(null);
    onSignUpStep?.(null);
  }

  // The overlay's way out, for an attempt that has run past anything legitimate. The request may
  // still be in flight -- nothing can recall it -- so this only stops waiting for it: the screen
  // comes back, and a late answer is handled as finish() says above.
  function abandon() {
    abandonAttempt();
    setError({ message: "That's taking longer than it should. Please try again." });
  }

  // The overlay is `busy`, and nothing else can keep it up. Its three independent exits are listed
  // in SigningInOverlay.jsx: finish()'s `finally`, this page unmounting, and "Start over".
  const overlay = busy && (
    <SigningInOverlay
      label={signUp ? 'Creating your account…' : 'Signing you in…'}
      onAbandon={abandon}
      quiet={!!signUp}
    />
  );

  if (signUp) {
    return (
      <>
        {overlay}
        <SignUpDetails
          provider={signUp.provider}
          askWhenNothingKnown={askWhenNothingKnown}
          you={you}
          asksAccountName={asksAccountName}
          busy={busy}
          error={error}
          onSubmit={(details) => finish(signUp.provider, signUp.token, details)}
        />
      </>
    );
  }

  return (
    <div>
      {overlay}
      {!onEmail && (
        <div style={dividerStyle} aria-hidden="true">
          <span style={dividerLineStyle} />
          <span>or</span>
          <span style={dividerLineStyle} />
        </div>
      )}
      <SignInError error={error} />
      <ProviderButtons
        size="large"
        disabled={busy}
        onEmail={onEmail}
        lastUsed={lastSignInMethod()}
        // Not returned: ProviderButton keeps its own button disabled until onToken settles, so
        // handing it the attempt would leave that button disabled for as long as a stuck attempt
        // runs -- even after "Start over". `busy` (disabled above) covers the attempt instead.
        onToken={(provider, token) => { finish(provider, token, {}); }}
        onError={(err) => setError(providerErrorForScreen(err))}
      />
    </div>
  );
}

// A new person: what to call them, and nothing else (a trainer names the account too). Same fields and
// caps as the Register form, which this replaces for an Apple / Google sign-up.
//
// "Already have an account?" is here because this step is exactly where the mistake the
// whole sign-in hint exists for lands: the server has just said it doesn't know this person, and
// nothing has been created yet, so Back costs nothing. It works on a device with nothing remembered
// (a new phone, a reinstall), which no on-device hint can. Where this device has signed in some
// OTHER way before, it names that way; otherwise it says "a different way".
function SignUpDetails({ provider, askWhenNothingKnown, you, asksAccountName, busy, error, onSubmit }) {
  const { name: personName, color } = you;
  const [accountName, setAccountName] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    const name = personName.trim();
    if (!name) return;
    onSubmit({ personName: name, color, accountName: asksAccountName ? accountName.trim() || `${name}'s Account` : undefined });
  }

  return (
    <form onSubmit={handleSubmit} className="auth-form">
      <h2 className="auth-form-title">What should we call you?</h2>
      <p className="auth-form-sub">This is the name on your workouts.</p>
      <ExistingAccountHint provider={provider} askWhenNothingKnown={askWhenNothingKnown} />
      <SignInError error={error} />
      <label htmlFor="signup-person-name" style={fieldLabelStyle}>Your name</label>
      <input
        id="signup-person-name"
        className="input"
        required
        maxLength={FIELD_LIMITS.personName}
        autoComplete="given-name"
        placeholder="e.g. Alex"
        value={personName}
        onChange={(e) => you.change({ name: e.target.value })}
        style={{ marginBottom: 'var(--space-4)' }}
      />
      <YouColors color={color} onColor={(key) => you.change({ color: key })} labelStyle={fieldLabelStyle} />
      {asksAccountName && (
        <>
          <label htmlFor="signup-account-name" style={fieldLabelStyle}>Account name (optional)</label>
          <input
            id="signup-account-name"
            className="input"
            maxLength={FIELD_LIMITS.accountName}
            placeholder={personName.trim() ? `Defaults to ${personName.trim()}'s Account` : ''}
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            style={{ marginBottom: 'var(--space-4)' }}
          />
        </>
      )}
      <button type="submit" disabled={busy || !personName.trim()} className="btn btn-primary btn-lg btn-full pressable">
        {busy ? 'Creating your account…' : 'Create account'}
      </button>
      {/* The agreement sits under the button that creates the account, because this is where an
          Apple / Google sign-up actually happens -- and it can be reached from the Sign in page, which
          (unlike Register) shows no Terms of its own. */}
      <p className="signup-consent">
        By creating an account, you agree to our <LegalLinks />.
      </p>
    </form>
  );
}

// `askWhenNothingKnown` is false on Sign up: there the general "a different way" question would
// only make a new person doubt the choice they just made. The named version always shows, because
// a device that has signed in another way is the real sign of a duplicate in the making.
function ExistingAccountHint({ provider, askWhenNothingKnown }) {
  const others = describeSignInMethods(usedSignInMethods().filter((m) => m !== provider));
  if (!others && !askWhenNothingKnown) return null;
  return (
    <p className="sign-in-method-hint" data-testid="existing-account-hint" style={{ margin: '0 0 var(--space-4)' }}>
      <strong>Already have an account?</strong>{' '}
      {others ? `You may have signed up with ${others}.` : 'You may have signed up a different way.'}{' '}
      Go back and sign in that way instead.
    </p>
  );
}

// A provider's failure in the words lib/native wrote for people (`signInFailure`), with its code;
// anything else that reaches onError (a missing test hook, an unexpected throw) gets one plain
// sentence rather than a developer's message.
function providerErrorForScreen(err) {
  if (err?.signInFailure) return { message: err.message, code: err.code };
  return { message: "Couldn't sign you in. Please try again." };
}

// The message first, in plain words; the code underneath, small, for anyone writing to support.
function SignInError({ error }) {
  if (!error) return null;
  return (
    <div role="alert" style={errorBannerStyle}>
      {error.message}
      {error.code && <span className="sign-in-error-code">Error code: {error.code}</span>}
    </div>
  );
}

const dividerStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-3)',
  margin: 'var(--space-5) 0 var(--space-4)',
  color: 'var(--color-muted)',
  fontSize: 'var(--text-sm)',
};

const dividerLineStyle = { flex: 1, height: 1, background: 'var(--color-border)' };
