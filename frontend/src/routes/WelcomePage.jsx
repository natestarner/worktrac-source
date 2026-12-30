import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import logoLight from '../assets/huddle-lockup-vertical-onlight.svg';
import logoDark from '../assets/huddle-lockup-vertical-ondark.svg';
import AccountPicker from '../components/auth/AccountPicker';
import AuthScene from '../components/auth/AuthScene';
import SocialSignIn from '../components/auth/SocialSignIn';
import { pillIntoApp } from '../components/auth/pillIntoApp';
import YouPill from '../components/auth/YouPill';
import { useYou } from '../components/auth/useYou';
import { returningToSharedLink, takeAfterSignIn } from '../lib/afterSignIn';
import { useUI } from '../context/UIContext';

// The first screen on a device nobody has signed in on (Nate, 2026-12-27, "B"): what Huddle is, and the
// three ways in as equals. ProtectedRoute decides who sees it; everyone else keeps Sign in.
//
// Apple and Google work out for themselves whether this is a new person or somebody with an account on a
// new phone, exactly as on Sign in, so nobody has to choose first. Email can't tell, so it opens Sign up,
// with "Sign in" under it for the rest.
//
// One tree in both states, because SocialSignIn holds the provider's token while it asks for a name:
// moving it would lose the sign-up half way. So the name step only swaps classes.
export default function WelcomePage() {
  const { chooseAccount } = useAuth();
  const { deferOnboarding } = useUI();
  const navigate = useNavigate();
  const [choice, setChoice] = useState(null);
  const [error, setError] = useState('');
  const [signingUp, setSigningUp] = useState(null); // { back } while a new person gives their name
  const you = useYou();

  function enter() {
    if (returningToSharedLink()) deferOnboarding();
    pillIntoApp();
    navigate(takeAfterSignIn());
  }

  async function handleChoose(accountId) {
    setError('');
    try {
      await chooseAccount(accountId, choice.selectionToken);
      enter();
    } catch (err) {
      setError(err.message || 'That took too long. Sign in again to pick a household.');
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
    <main className={`auth-page ${signingUp ? 'auth-page--you' : 'auth-page--welcome'}`}>
      <title>Welcome · Huddle</title>
      <AuthScene withLogo />
      <div className={`auth-card${signingUp ? '' : ' auth-card--centered'}`}>
        {signingUp && <YouPill {...you} onColor={(color) => you.change({ color })} onBack={signingUp.back} />}
        <div className={signingUp ? 'auth-sheet' : undefined}>
        {!signingUp && (
          <picture>
            <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
            <img src={logoLight} alt="Huddle" className="auth-logo" />
          </picture>
        )}
        {!signingUp && (
          <>
            <h1 className="sr-only">Welcome to Huddle</h1>
            <p className="auth-welcome-line">Just you, or the whole family.</p>
          </>
        )}
        <SocialSignIn
          onSignedIn={enter}
          onNeedsChoice={setChoice}
          onSignUpStep={setSigningUp}
          you={you}
          onEmail={() => navigate('/register', { state: { fromWelcome: true } })}
        />
        {!signingUp && (
          <p className="auth-foot">
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        )}
        </div>
      </div>
    </main>
  );
}
