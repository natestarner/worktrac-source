import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isOfflineError } from '../api/client';
import { previewSecureAccount, secureAccount } from '../api/emailChange';
import Spinner from '../components/shared/Spinner';
import PasswordInput from '../components/shared/PasswordInput';
import { errorBannerStyle, fieldLabelStyle } from '../components/auth/authStyles';
import logoLight from '../assets/huddle-lockup-vertical-onlight.svg';
import logoDark from '../assets/huddle-lockup-vertical-ondark.svg';
import { FIELD_LIMITS } from '../utils/fieldLimits';
import AuthScene from '../components/auth/AuthScene';
import AuthWayOut from '../components/auth/AuthWayOut';

/**
 * Where the "This wasn't me: secure my account" link lands: the button in the notice mailed to a
 * login's OLD address when its email changed (EmailChangeService).
 *
 * It puts that address back, sets a new password, removes any Apple / Google sign-in connected since
 * the change, and signs out every device and AI app. It signs nobody in: the person signs in after,
 * with the address and the password they just got back.
 *
 * Gated on a live preview, like /join, and for the same reasons (resilience.md's register): there is
 * nothing to show offline behind a link that cannot be used offline, and ⚠️ a link we could not
 * CHECK must say "couldn't reach Huddle", never "no longer works". Somebody who has just lost their
 * login to a stranger must not be told their only way back is dead because of a cold start.
 */
export default function SecureAccountPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const changeId = Number(params.get('c'));
  const token = params.get('t');
  const linkIsIncomplete = !changeId || !token;

  const [email, setEmail] = useState(null);
  const [checkError, setCheckError] = useState('');
  const [unreachable, setUnreachable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (linkIsIncomplete) return undefined;
    let cancelled = false;
    previewSecureAccount({ changeId, token })
      .then((preview) => {
        if (!cancelled) setEmail(preview.email);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isOfflineError(err)) {
          setUnreachable(true);
          setCheckError('Couldn’t reach Huddle to check this link. Check your connection and try again.');
        } else {
          setCheckError(err.message
            || 'This link no longer works. If someone else changed your Huddle email, contact support@huddle.fitness.');
        }
      });
    return () => { cancelled = true; };
  }, [changeId, token, linkIsIncomplete, attempt]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    if (password.length < 8) {
      setFieldError('Use at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setFieldError('Those don’t match.');
      return;
    }
    setFieldError('');
    setError('');
    setSubmitting(true);
    try {
      await secureAccount({ changeId, token, newPassword: password });
      navigate('/login', {
        state: { message: `Secured. Sign in as ${email} with your new password. Every other device was signed out.` },
      });
    } catch (err) {
      setError(isOfflineError(err)
        ? 'Couldn’t reach Huddle. Nothing changed yet. Check your connection and try again.'
        : (err.message || 'That didn’t work. Contact support@huddle.fitness.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <AuthScene />
      <form onSubmit={handleSubmit} className="auth-card auth-card--centered">
        <picture>
          <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
          <img src={logoLight} alt="Huddle" className="auth-logo" />
        </picture>

        <h1 style={headingStyle}>Secure your account</h1>
        <title>Secure your account · Huddle</title>

        {linkIsIncomplete ? (
          <>
            <div role="alert" style={errorBannerStyle}>
              This link is missing part of its address. Open the full link from the email.
            </div>
            <AuthWayOut />
          </>
        ) : checkError ? (
          <>
            <div role="alert" style={errorBannerStyle}>{checkError}</div>
            {!unreachable && <AuthWayOut />}
            {unreachable && (
              <button
                type="button"
                onClick={() => {
                  setCheckError('');
                  setUnreachable(false);
                  setAttempt((n) => n + 1);
                }}
                className="btn btn-primary btn-lg btn-full pressable"
              >
                Try again
              </button>
            )}
          </>
        ) : !email ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--space-6)' }}>
            <Spinner />
          </div>
        ) : (
          <>
            <p style={introStyle}>
              This puts <strong>{email}</strong> back as your Huddle email and sets a new password. It
              also removes any Apple or Google sign-in connected since the change, and signs out every
              device and connected AI app. Your workouts aren&rsquo;t touched.
            </p>

            {error && <div role="alert" style={errorBannerStyle}>{error}</div>}

            {/* The address the password manager should save this password against. */}
            <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />

            <div style={{ textAlign: 'left', marginBottom: 'var(--space-4)' }}>
              <label htmlFor="secure-password" style={fieldLabelStyle}>New password</label>
              <PasswordInput
                id="secure-password"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                maxLength={FIELD_LIMITS.password}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div style={{ textAlign: 'left', marginBottom: 'var(--space-4)' }}>
              <label htmlFor="secure-password-confirm" style={fieldLabelStyle}>Confirm new password</label>
              <PasswordInput
                id="secure-password-confirm"
                autoComplete="new-password"
                maxLength={FIELD_LIMITS.password}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                error={fieldError || undefined}
              />
            </div>

            <button
              type="submit"
              aria-disabled={submitting || undefined}
              className="btn btn-primary btn-lg btn-full pressable"
              style={{ position: 'relative' }}
            >
              <span style={{ color: submitting ? 'transparent' : undefined }}>Secure my account</span>
              {submitting && (
                <span style={spinnerWrapStyle}>
                  <Spinner color="currentColor" />
                </span>
              )}
            </button>
          </>
        )}
      </form>
    </main>
  );
}

const headingStyle = {
  fontSize: 'var(--text-lg)',
  marginBottom: 'var(--space-2)',
};

const introStyle = {
  fontSize: 'var(--text-sm)',
  lineHeight: 1.55,
  color: 'var(--color-muted)',
  marginBottom: 'var(--space-5)',
  overflowWrap: 'anywhere',
};

const spinnerWrapStyle = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};
