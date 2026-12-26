import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { errorBannerStyle, inputStyle, primaryButtonStyle } from '../components/auth/authStyles';
import Spinner from '../components/shared/Spinner';
import logoLight from '../assets/huddle-lockup-vertical-onlight.svg';
import logoDark from '../assets/huddle-lockup-vertical-ondark.svg';
import LegalLinks from '../components/shared/LegalLinks';
import { FIELD_LIMITS } from '../utils/fieldLimits';
import SocialSignIn from '../components/auth/SocialSignIn';
import AccountPicker from '../components/auth/AccountPicker';
import { useUI } from '../context/UIContext';
import { returningToSharedRoutine, takeAfterSignIn } from '../lib/afterSignIn';
import PasswordInput from '../components/shared/PasswordInput';

// Every paid plan a marketing CTA is allowed to name on the way in. marketing/index.html's
// "Go Plus" button links here as /register?plan=plus, and every CTA on
// marketing/for-trainers.html as /register?plan=pro. Carrying that intent through registration is
// what lets someone who arrived wanting to pay land on the billing screen after confirming their
// email, rather than on Log with no idea where to go next.
//
// ⚠️ for-trainers.html shipped its ?plan=pro CTAs while this only understood 'plus', so every
// trainer who clicked one registered with no intent at all and was dropped on Log -- while a
// family clicking "Go Plus" was carried to billing. Nothing failed; the param was simply read as
// "no plan named". A new marketing CTA that names a plan needs its key HERE too, or it silently
// does nothing.
//
// A Map rather than an object literal, because the key comes straight off a URL: a plain object
// resolves `?plan=toString` (or constructor, or valueOf) to an inherited Object.prototype member,
// which is truthy and would read as a named plan. A Map only ever answers for keys actually put
// in it.
const MARKETING_PLAN_INTENTS = new Map([
  ['plus', 'PLUS'],
  ['pro', 'PRO'],
]);

export default function RegisterPage() {
  const { register, chooseAccount } = useAuth();
  const { deferOnboarding } = useUI();
  const navigate = useNavigate();
  // Apple / Google: the household picker (somebody with two households who tapped Apple here), and
  // the sign-up name step, during which this page's own form steps aside. See SocialSignIn.
  const [choice, setChoice] = useState(null);
  const [signingUp, setSigningUp] = useState(false);
  // 'PLUS' | 'PRO' | null. Anything else in the URL is ignored -- this is a hint from a URL, not a
  // capability. It decides where someone lands, never what they are entitled to: the plan an
  // account actually holds is derived server-side from the subscription, never from this.
  const [searchParams] = useSearchParams();
  const wantsPlan = MARKETING_PLAN_INTENTS.get(searchParams.get('plan')) ?? null;
  // Everything on this page that says "household" is family-shaped copy, and it is wrong for
  // someone who followed a for-trainers.html CTA here: they are about to run a practice, not a
  // household, and the account NAME they type (or leave blank) is what a client eventually reads
  // back in their invite email ("You've been added to {accountName}") -- see
  // MembershipInviteIssuedEvent's accountNoun for the half of that sentence this page cannot fix.
  // wantsPlan is only a hint from a marketing link, never a guarantee, so this reaches for the
  // generic "account" rather than presuming "practice" (AccountVocab's actual Pro noun).
  const isProIntent = wantsPlan === 'PRO';
  // "Use a different email" on the confirm screen comes back here with what was typed, so fixing
  // one letter of an address doesn't mean typing the whole form again. Never the password: it is
  // not carried through router state, and retyping it is the price of starting over.
  const location = useLocation();
  const startOver = location.state?.startOver ?? null;
  // Arrived from a shared routine's Sign up (Duet loop 2, round 1): say which routine they're adding.
  // Only a name, from this tab's history state; returning to the link is afterSignIn's job.
  const sharedRoutineName =
    typeof location.state?.sharedRoutineName === 'string' ? location.state.sharedRoutineName.slice(0, 200) : null;
  const [personName, setPersonName] = useState(startOver?.personName ?? '');
  const [accountName, setAccountName] = useState(startOver?.accountName ?? '');
  const [email, setEmail] = useState(startOver?.email ?? '');
  const [password, setPassword] = useState('');
  const [personNameError, setPersonNameError] = useState(false);
  const [emailError, setEmailError] = useState(false);
  const [passwordError, setPasswordError] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Mirrors what the server actually does with a blank name -- RegistrationService builds
  // `personName + "'s Household"`. Derived from the name field as it is typed so the placeholder
  // is never a promise the backend doesn't keep. This was previously the literal string
  // "Defaults to “{name}'s Household”": a plain JSX attribute, so `{name}` was not interpolated
  // and every new household saw the braces on screen.
  //
  // ⚠️ For a Pro-intent arrival, `defaultAccountName` is what actually gets SENT on submit below,
  // not just previewed -- leaving the field blank must not fall through to the backend's own
  // "'s Household" default, or the placeholder here would be a promise this page doesn't keep.
  const trimmedPersonName = personName.trim();
  const defaultAccountName = trimmedPersonName
    ? `${trimmedPersonName}'s ${isProIntent ? 'Account' : 'Household'}`
    : null;
  const accountNamePlaceholder = defaultAccountName
    ? `Defaults to “${defaultAccountName}”`
    : 'We’ll name it after you';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    let hasError = false;
    if (!trimmedPersonName) {
      setPersonNameError(true);
      hasError = true;
    }
    if (!trimmedEmail) {
      setEmailError(true);
      hasError = true;
    }
    if (password.length < 8) {
      setPasswordError(true);
      hasError = true;
    }
    if (hasError) return;

    setSubmitting(true);
    try {
      // A blank field still falls through to the SERVER's default for Free/Plus (unchanged), but a
      // Pro-intent arrival supplies its own -- otherwise the field promises "…'s Account" while the
      // backend silently writes "…'s Household" the moment nobody typed anything.
      const submittedAccountName = accountName.trim() || (isProIntent ? defaultAccountName : accountName);
      await register({ accountName: submittedAccountName, email: trimmedEmail, password, personName: trimmedPersonName });
      navigate('/confirm-email', {
        state: { email: trimmedEmail, wantsPlan, personName: trimmedPersonName, accountName: accountName.trim() },
      });
    } catch (err) {
      setError(err.message || 'Could not register');
    } finally {
      setSubmitting(false);
    }
  }

  // Signed in with Apple / Google from here: honour a marketing plan intent exactly as
  // ConfirmEmailPage does for a password registration.
  function afterProviderSignIn() {
    if (wantsPlan) {
      deferOnboarding();
      navigate(`/app/billing?intent=${wantsPlan.toLowerCase()}`);
    } else {
      // Arrived from a routine shared by link: back to it, with the welcome held until it is added
      // (Duet loop 2, C; AppShell lifts the hold once they leave that page).
      if (returningToSharedRoutine()) deferOnboarding();
      navigate(takeAfterSignIn());
    }
  }

  async function handleChoose(accountId) {
    setError('');
    try {
      await chooseAccount(accountId, choice.selectionToken);
      afterProviderSignIn();
    } catch (err) {
      setError(err.message || 'That took too long. Sign in again to pick a household.');
      setChoice(null);
    }
  }

  if (choice) {
    return (
      <AccountPicker
        accounts={choice.accounts}
        onChoose={handleChoose}
        onCancel={() => { setChoice(null); setError(''); }}
        error={error}
      />
    );
  }

  return (
    <main
      style={{
        minHeight: 'var(--viewport-min-height)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--color-bg)',
        padding: 'var(--space-6)',
      }}
    >
      {/* The card is a wrapper, not the form: the Apple / Google block is a sibling of the
          password form because its sign-up step is a form of its own (forms can't nest). */}
      <div
        style={{
          background: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-xl)',
          padding: 'var(--space-10) var(--space-8)',
          width: 560,
          maxWidth: '100%',
          boxShadow: 'var(--shadow-2), var(--elevation-hairline)',
        }}
      >
        <picture>
          <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
          <img
            src={logoLight}
            alt="Huddle"
            style={{ display: 'block', margin: '0 auto 24px', width: 216, maxWidth: '100%', height: 'auto' }}
          />
        </picture>

        {!signingUp && (
        <form onSubmit={handleSubmit}>

        {sharedRoutineName && (
          <p className="register-shared-routine">
            Sign up to add <strong>{sharedRoutineName}</strong> to your routines.
          </p>
        )}
        <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'var(--weight-bold)', margin: '0 0 var(--space-1)', textAlign: 'center' }}>
          {isProIntent ? 'Create your account' : 'Create your household'}
        </h1>
        <title>{`${isProIntent ? 'Create your account' : 'Create your household'} · Huddle`}</title>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginBottom: 'var(--space-6)', textAlign: 'center' }}>
          You'll be the primary login — kids and training partners get added inside the app, no login needed.
        </div>

        {error && (
          <div role="alert" style={errorBannerStyle}>
            {error}
          </div>
        )}

        <label htmlFor="person-name" style={labelStyle}>Your name</label>
        <input
          id="person-name"
          name="name"
          autoComplete="name"
          placeholder="e.g. Alex"
          maxLength={FIELD_LIMITS.personName}
          value={personName}
          onChange={(e) => {
            setPersonName(e.target.value);
            if (personNameError) setPersonNameError(false);
          }}
          aria-invalid={personNameError || undefined}
          aria-describedby={personNameError ? 'person-name-error' : undefined}
          className={`input ${personNameError ? 'input-invalid' : ''}`} style={inputStyle}
        />
        {personNameError && <div id="person-name-error" style={fieldErrorStyle}>Enter your name.</div>}

        <label htmlFor="account-name" style={labelStyle}>
          {isProIntent ? 'Account name (optional)' : 'Household name (optional)'}
        </label>
        <input
          id="account-name"
          name="organization"
          placeholder={accountNamePlaceholder}
          value={accountName}
          maxLength={FIELD_LIMITS.accountName}
          onChange={(e) => setAccountName(e.target.value)}
          className="input" style={inputStyle}
        />

        <label htmlFor="email" style={labelStyle}>Email</label>
        <input
          type="email"
          id="email"
          name="email"
          autoComplete="username"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (emailError) setEmailError(false);
          }}
          aria-invalid={emailError || undefined}
          aria-describedby={emailError ? 'email-error' : undefined}
          className={`input ${emailError ? 'input-invalid' : ''}`} style={inputStyle}
        />
        {emailError && <div id="email-error" style={fieldErrorStyle}>Enter your email address.</div>}

        <label htmlFor="password" style={labelStyle}>Password</label>
        <PasswordInput
          id="password"
          name="new-password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          maxLength={FIELD_LIMITS.password}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError) setPasswordError(false);
          }}
          aria-invalid={passwordError || undefined}
          aria-describedby={passwordError ? 'password-error' : undefined}
          className={`input ${passwordError ? 'input-invalid' : ''}`} style={inputStyle}
        />
        {passwordError && <div id="password-error" style={fieldErrorStyle}>Password must be at least 8 characters.</div>}

        <button type="submit" disabled={submitting} className="btn btn-primary btn-lg btn-full pressable" style={{ ...primaryButtonStyle, position: 'relative' }}>
          <span style={{ visibility: submitting ? 'hidden' : undefined }}>{isProIntent ? 'Create account' : 'Create household'}</span>
          {submitting && (
            <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Spinner color="currentColor" />
            </span>
          )}
        </button>

        </form>
        )}

        <SocialSignIn
          onSignedIn={afterProviderSignIn}
          onNeedsChoice={setChoice}
          onSignUpStep={setSigningUp}
          accountNoun={isProIntent ? 'Account' : 'Household'}
          // Somebody here chose Sign up, so a blanket "Already have a household?" would only plant
          // doubt at the moment they commit. It still asks when this device has signed in some
          // OTHER way before, which is the mistake worth stopping.
          askWhenNothingKnown={false}
        />

        {/* Below both ways in, so it covers an Apple / Google sign-up as much as a password one.
            Hidden during the Apple / Google name step, which carries the same line under its own
            Create button (SocialSignIn) -- one agreement on screen, beside the action it covers. */}
        {!signingUp && (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-muted)', marginTop: 'var(--space-4)', textAlign: 'center' }}>
            By creating {isProIntent ? 'an account' : 'a household'}, you agree to our <LegalLinks />.
          </div>
        )}

        {!signingUp && (
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 'var(--space-5)', textAlign: 'center' }}>
            Already have an account? <Link to="/login" style={{ color: 'var(--color-accent-text)', fontWeight: 'var(--weight-semibold)' }}>Sign in</Link>
          </div>
        )}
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
