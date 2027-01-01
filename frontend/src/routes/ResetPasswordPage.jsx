import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { availableSignInProviders } from '../lib/native';
import { describeSignInMethods } from '../lib/lastSignInMethod';
import { useAuth } from '../context/AuthContext';
import { inputStyle, primaryButtonStyle } from '../components/auth/authStyles';
import Spinner from '../components/shared/Spinner';
import { FIELD_LIMITS } from '../utils/fieldLimits';
import PasswordInput from '../components/shared/PasswordInput';
import CodeInput from '../components/auth/CodeInput';
import AuthScene from '../components/auth/AuthScene';
import { formatRestTime } from '../utils/datetime';
import FormError from '../components/shared/FormError';

const RESEND_COOLDOWN_SECONDS = 60;

export default function ResetPasswordPage() {
  const { resetPassword, resendResetCode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const email = location.state?.email;

  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  // The first code left a moment ago, so the page opens counting, as the sign-up code page does, and for every email:
  // whether an account has it is never told. By the clock, which goes on while the person is in their mail.
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, RESEND_COOLDOWN_SECONDS - Math.max(0, Math.floor((now - sentAt) / 1000)));
  const [justSent, setJustSent] = useState(false);
  // Shown to everyone, whatever email was typed, so it says nothing about whether that email has an
  // account. It is the one hint that works on a NEW device: someone who joined with Apple's "Hide
  // My Email" has an account under a relay address, so the email they typed matches nothing and no
  // code will ever come. Names only the providers this build offers; none offered, no line.
  const [providerNames] = useState(() => describeSignInMethods(availableSignInProviders()));

  useEffect(() => {
    if (wait === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [wait === 0, sentAt]); // eslint-disable-line react-hooks/exhaustive-deps -- one timer for each wait, not each second

  // Reloading loses router state -- this page can't function without knowing which email to
  // reset, so send the user back to start the reset request again rather than show a dead form.
  if (!email) {
    return <Navigate to="/forgot-password" replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmedCode = code.trim();
    let hasError = false;
    if (!/^\d{6}$/.test(trimmedCode)) {
      setCodeError(true);
      hasError = true;
    }
    if (password.length < 8) {
      setPasswordError(true);
      hasError = true;
    }
    if (hasError) return;

    setSubmitting(true);
    try {
      await resetPassword({ email, code: trimmedCode, password });
      navigate('/login', { state: { message: 'Password reset. Sign in with your new password.' } });
    } catch (err) {
      setError(err.message || "Couldn't reset your password");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError('');
    setJustSent(false);
    setResending(true);
    try {
      await resendResetCode({ email });
      setSentAt(Date.now());
      setNow(Date.now());
      setCode(''); // the old one stops working when a new one is sent
      setJustSent(true);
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
      className="auth-page code-screen"
    >
      <AuthScene />
      <form
        onSubmit={handleSubmit}
        className="auth-card auth-card--narrow"
      >
        <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'var(--weight-bold)', margin: '0 0 var(--space-1)', textAlign: 'center' }}>Check your email</h1>
        <title>Check your email · Huddle</title>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginBottom: 'var(--space-6)', textAlign: 'center' }}>
          If an account exists for {email}, we've sent a 6-digit reset code. Enter it below with your new password.
        </div>

        <FormError>{error}</FormError>

        <label htmlFor="reset-code" style={labelStyle}>Reset code</label>
        <CodeInput
          autoFocus
          id="reset-code"
          value={code}
          onChange={(next) => {
            setCode(next);
            if (codeError) setCodeError(false);
          }}
          invalid={codeError}
          style={inputStyle}
        />
        {codeError && <div style={fieldErrorStyle}>Enter the 6-digit code.</div>}

        <label htmlFor="new-password" style={labelStyle}>New password</label>
        <PasswordInput
          id="new-password"
          name="new-password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          maxLength={FIELD_LIMITS.password}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError) setPasswordError(false);
          }}
          className={`input ${passwordError ? 'input-invalid' : ''}`}
          style={inputStyle}
        />
        {passwordError && <div style={fieldErrorStyle}>Password must be at least 8 characters.</div>}

        <button type="submit" disabled={submitting} className="btn btn-primary btn-lg btn-full pressable" style={{ ...primaryButtonStyle, position: 'relative' }}>
          <span style={{ visibility: submitting ? 'hidden' : undefined }}>Reset password</span>
          {submitting && (
            <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Spinner color="currentColor" />
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleResend}
          disabled={resending || wait > 0}
          style={{
            position: 'relative',
            width: '100%',
            minHeight: 44,
            padding: 'var(--space-3)',
            marginTop: 'var(--space-2)',
            background: 'transparent',
            color: resending || wait > 0 ? 'var(--color-muted)' : 'var(--color-accent-text)',
            border: 'none',
            fontSize: 'var(--text-sm)',
            fontWeight: 'var(--weight-semibold)',
            cursor: resending || wait > 0 ? 'default' : 'pointer',
          }}
        >
          <span style={{ visibility: resending ? 'hidden' : undefined }}>
            {wait > 0 ? `Send a new code in ${formatRestTime(wait)}` : 'Send a new code'}
          </span>
          {resending && (
            <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Spinner color="var(--color-muted)" />
            </span>
          )}
        </button>
        {/* As on the sign-up code page: a mistyped address is a one-letter fix. */}
        <button
          type="button"
          onClick={() => navigate('/forgot-password', { replace: true, state: { email } })}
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
        {justSent && wait > 0 && (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-muted)', textAlign: 'center', marginTop: 'var(--space-2)' }}>
            If an account exists for {email}, a new code is on its way.
          </div>
        )}
        {providerNames && (
          <p className="sign-in-method-hint" data-testid="reset-no-code-provider-hint" style={{ margin: 'var(--space-4) 0 0' }}>
            <strong>No code?</strong> If you signed up with {providerNames}, your account has no
            password to reset: tap Continue with {providerNames} on the{' '}
            <Link to="/login" style={{ color: 'var(--color-accent-text)', fontWeight: 'var(--weight-semibold)' }}>
              Sign in screen
            </Link>{' '}
            instead.
          </p>
        )}
      </form>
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
