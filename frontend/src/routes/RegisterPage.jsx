import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { emailProblem } from '../components/auth/emailProblem';
import { errorBannerStyle, inputStyle, primaryButtonStyle } from '../components/auth/authStyles';
import Spinner from '../components/shared/Spinner';
import LegalLinks from '../components/shared/LegalLinks';
import { FIELD_LIMITS } from '../utils/fieldLimits';
import SocialSignIn from '../components/auth/SocialSignIn';
import AccountPicker from '../components/auth/AccountPicker';
import { useUI } from '../context/UIContext';
import { returningToSharedLink, takeAfterSignIn } from '../lib/afterSignIn';
import { keepPendingSignUp } from '../lib/pendingSignUp';
import PasswordInput from '../components/shared/PasswordInput';
import AuthScene from '../components/auth/AuthScene';
import { glideToTop, pillIntoApp, turnSignUpPage } from '../components/auth/pillIntoApp';
import YouColors from '../components/auth/YouColors';
import YouPill from '../components/auth/YouPill';
import { useYou } from '../components/auth/useYou';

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
  const [signingUp, setSigningUp] = useState(null);
  // 'PLUS' | 'PRO' | null. Anything else in the URL is ignored -- this is a hint from a URL, not a
  // capability. It decides where someone lands, never what they are entitled to: the plan an
  // account actually holds is derived server-side from the subscription, never from this.
  const [searchParams] = useSearchParams();
  const wantsPlan = MARKETING_PLAN_INTENTS.get(searchParams.get('plan')) ?? null;
  // Only a trainer is asked what the account is called: the NAME they type (or leave blank) is what a
  // client eventually reads back in their invite email ("You've been added to {accountName}") -- see
  // MembershipInviteIssuedEvent's accountNoun for the half of that sentence this page cannot fix.
  // Everybody else gets "{name}'s Household" from the server and can change it on Profile
  // (Nate, 2026-12-27).
  const isProIntent = wantsPlan === 'PRO';
  // "Use a different email" on the confirm screen comes back here with what was typed, so fixing
  // one letter of an address doesn't mean typing the whole form again. Never the password: it is
  // not carried through router state, and retyping it is the price of starting over.
  const location = useLocation();
  const startOver = location.state?.startOver ?? null;
  // Came from the welcome screen's "Continue with email": Apple and Google were beside it a moment ago,
  // so this is only the form, with a way back to them. Arriving any other way (the website, Sign in's
  // Sign up, a shared routine), this page is the first to offer them, and does.
  const fromWelcome = location.state?.fromWelcome === true;
  // Arrived from a shared routine's or program's Sign up (Duet loop 2, round 1): say which one they're adding.
  // Only a name, from this tab's history state; returning to the link is afterSignIn's job.
  const nameFrom = (value) => (typeof value === 'string' ? value.slice(0, 200) : null);
  const sharedRoutineName = nameFrom(location.state?.sharedRoutineName);
  const sharedProgramName = nameFrom(location.state?.sharedProgramName);
  const you = useYou({ name: startOver?.personName, color: startOver?.color });
  const { name: personName, color } = you;
  const [accountName, setAccountName] = useState(startOver?.accountName ?? '');
  const [email, setEmail] = useState(startOver?.email ?? '');
  const [password, setPassword] = useState('');
  const [personNameError, setPersonNameError] = useState(false);
  const [emailError, setEmailError] = useState(null); // what is wrong with it, in words
  const [passwordError, setPasswordError] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // ⚠️ A trainer's `defaultAccountName` is what actually gets SENT on submit below, not just
  // previewed -- leaving the field blank must not fall through to the backend's own "'s Household"
  // default, or the placeholder here would be a promise this page doesn't keep.
  const trimmedPersonName = personName.trim();
  const defaultAccountName = trimmedPersonName ? `${trimmedPersonName}'s Account` : null;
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
    const problem = emailProblem(trimmedEmail);
    if (problem) {
      setEmailError(problem);
      hasError = true;
    }
    if (password.length < 8) {
      setPasswordError(true);
      hasError = true;
    }
    if (hasError) return;

    setSubmitting(true);
    const atTop = glideToTop();
    try {
      // Blank is the SERVER's to name ("{name}'s Household"), except for a trainer (above).
      const submittedAccountName = isProIntent ? accountName.trim() || defaultAccountName : '';
      const started = await register({ accountName: submittedAccountName, email: trimmedEmail, password, personName: trimmedPersonName });
      const signUp = { email: trimmedEmail, signUpKey: started?.signUpKey, wantsPlan, fromWelcome, personName: trimmedPersonName, accountName: accountName.trim(), color };
      keepPendingSignUp(signUp);
      await atTop;
      turnSignUpPage();
      navigate('/confirm-email', { state: signUp });
    } catch (err) {
      setError(err.message || "Couldn't register");
    } finally {
      setSubmitting(false);
    }
  }

  // Signed in with Apple / Google from here: honour a marketing plan intent exactly as
  // ConfirmEmailPage does for a password registration.
  function afterProviderSignIn() {
    pillIntoApp();
    if (wantsPlan) {
      deferOnboarding();
      navigate(`/app/billing?intent=${wantsPlan.toLowerCase()}`);
    } else {
      // Arrived from a routine shared by link: back to it, with the welcome held until it is added
      // (Duet loop 2, C; AppShell lifts the hold once they leave that page).
      if (returningToSharedLink()) deferOnboarding();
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
    <main className="auth-page auth-page--you">
      <title>Create your account · Huddle</title>
      <AuthScene withLogo />
      {/* The card is a wrapper, not the form: the Apple / Google block is a sibling of the
          password form because its sign-up step is a form of its own (forms can't nest). */}
      <div className="auth-card">
        <YouPill
          {...you}
          onBack={signingUp?.back ?? (fromWelcome ? () => navigate('/welcome') : undefined)}
        />
        <div className="auth-sheet">

        {!signingUp && (
        <form onSubmit={handleSubmit} noValidate className="auth-form">

        {sharedProgramName && (
          <p className="register-shared-routine">
            Sign up to start <strong>{sharedProgramName}</strong>.
          </p>
        )}
        {sharedRoutineName && (
          <p className="register-shared-routine">
            Sign up to add <strong>{sharedRoutineName}</strong> to your routines.
          </p>
        )}
        <h1 className="auth-form-title">Create your account</h1>
        {/* On a phone the family line's height goes to the fields: the welcome screen and the website both say it first. */}
        <p className={`auth-form-sub${isProIntent ? '' : ' auth-form-sub--wide'}`}>
          {/* Who the page is for: a trainer read about kids and training partners (Duet, 2026-12-25). */}
          {isProIntent
            ? "You'll run the account. Add each client inside the app, then invite them to a login of their own."
            : 'Work out on your own or with your family.'}
        </p>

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
            you.change({ name: e.target.value });
            if (personNameError) setPersonNameError(false);
          }}
          aria-invalid={personNameError || undefined}
          aria-describedby={personNameError ? 'person-name-error' : undefined}
          className={`input ${personNameError ? 'input-invalid' : ''}`} style={inputStyle}
        />
        {personNameError && <div id="person-name-error" style={fieldErrorStyle}>Enter your name.</div>}

        <YouColors color={color} onColor={(key) => you.change({ color: key })} labelStyle={labelStyle} />

        {isProIntent && (
          <>
            <label htmlFor="account-name" style={labelStyle}>Account name (optional)</label>
            <input
              id="account-name"
              name="organization"
              placeholder={accountNamePlaceholder}
              value={accountName}
              maxLength={FIELD_LIMITS.accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="input" style={inputStyle}
            />
          </>
        )}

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
            if (emailError) setEmailError(null);
          }}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? 'email-error' : undefined}
          className={`input ${emailError ? 'input-invalid' : ''}`} style={inputStyle}
        />
        {emailError && <div id="email-error" style={fieldErrorStyle}>{emailError}</div>}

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
          <span style={{ visibility: submitting ? 'hidden' : undefined }}>Create account</span>
          {submitting && (
            <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Spinner color="currentColor" />
            </span>
          )}
        </button>

        </form>
        )}

        {!fromWelcome && (
          <SocialSignIn
            onSignedIn={afterProviderSignIn}
            onNeedsChoice={setChoice}
            onSignUpStep={setSigningUp}
            you={you}
            asksAccountName={isProIntent}
            // Somebody here chose Sign up, so a blanket "Already have an account?" would only plant
            // doubt at the moment they commit. It still asks when this device has signed in some
            // OTHER way before, which is the mistake worth stopping.
            askWhenNothingKnown={false}
          />
        )}

        {/* Below both ways in, so it covers an Apple / Google sign-up as much as a password one.
            Hidden during the Apple / Google name step, which carries the same line under its own
            Create button (SocialSignIn) -- one agreement on screen, beside the action it covers. */}
        {!signingUp && (
          <p className="signup-consent">
            By creating an account, you agree to our <LegalLinks />.
          </p>
        )}

        {!signingUp && (
          <div className="auth-foot auth-foot--ruled">
            <p>Already have an account? <Link to="/login">Sign in</Link></p>
            {/* A new household by mistake is the one thing here nobody can undo for themselves. */}
            {!isProIntent && <p>Invited by someone? Use the link in your email.</p>}
          </div>
        )}
        </div>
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
