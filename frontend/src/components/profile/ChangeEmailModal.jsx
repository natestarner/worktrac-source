import { useEffect, useState } from 'react';
import Spinner from '../shared/Spinner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import Input from '../shared/Input';
import PasswordInput from '../shared/PasswordInput';
import ProviderButtons from '../auth/ProviderButtons';
import CodeInput from '../auth/CodeInput';
import { useAuth } from '../../context/AuthContext';
import OfflineNotice from '../shared/OfflineNotice';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useSignInMethods } from '../../hooks/useSignInMethods';
import { queryKeys } from '../../api/queryKeys';
import { formatRestTime } from '../../utils/datetime';
import {
  cancelEmailChange,
  getPendingEmailChange,
  resendEmailChangeCode,
  startEmailChange,
} from '../../api/emailChange';
import { FIELD_LIMITS } from '../../utils/fieldLimits';

const OFFLINE = 'Changing your email needs a connection.';

/**
 * "Change your email", for whoever is signed in: the address THIS login signs in with.
 *
 * Two steps, and nothing changes until the second: (1) the new address plus proof that it's you
 * (the current password, or Apple / Google for a login with none); (2) the 6-digit code mailed to
 * the new address. Closing in between leaves the request waiting, and opening again picks it up
 * (GET /api/user/email/change), so switching to the mail app for the code costs nothing.
 *
 * Online-only (Tier-3): confirming MINTS a session (AuthContext.confirmEmailChange), so there is
 * nothing to queue. Every refusal here is the server explaining something only the person can act
 * on (wrong password, address in use, wrong code), hence showServerMessage.
 */
export default function ChangeEmailModal({ onClose, onChanged, isNotOwner }) {
  const { user, isAdmin, confirmEmailChange } = useAuth();
  const queryClient = useQueryClient();
  const { data: methods } = useSignInMethods();
  // Unknown reads as "has a password", as on the password card; the server's answer corrects it.
  const noPassword = methods?.hasPassword === false;
  const connected = (methods?.connected ?? []).map((c) => c.provider);

  const pendingQuery = useQuery({
    queryKey: queryKeys.pendingEmailChange(user?.id),
    queryFn: getPendingEmailChange,
    enabled: Boolean(user?.id),
    staleTime: 0,
    retry: false,
  });

  // What the person chose in this dialog (a code sent, "Use a different email"); undefined until
  // they act, and until then the dialog shows whatever the server says is waiting. Derived, not
  // copied into state, so a late answer to the read still lands.
  const [chosen, setChosen] = useState(undefined);
  const checking = pendingQuery.isPending && pendingQuery.fetchStatus === 'fetching';
  // A read that failed (offline, a cold start) reads as nothing waiting: the address step is
  // what's left, and starting again replaces any older request server-side.
  const pending = chosen !== undefined ? chosen : (pendingQuery.data ?? null);
  const setPending = setChosen;

  function forget() {
    queryClient.removeQueries({ queryKey: queryKeys.pendingEmailChange(user?.id) });
  }

  return (
    <Modal title="Change your email" onClose={onClose}>
      {checking && chosen === undefined ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--space-6)' }}>
          <Spinner />
        </div>
      ) : pending ? (
        <CodeStep
          pending={pending}
          onResent={setPending}
          onDifferentEmail={() => setPending(null)}
          onConfirmed={() => {
            forget();
            onChanged(pending.newEmail);
          }}
          onCancelled={() => {
            forget();
            onClose();
          }}
          confirmEmailChange={confirmEmailChange}
        />
      ) : (
        <AddressStep
          currentEmail={user?.email}
          noPassword={noPassword}
          providers={connected}
          isAdmin={isAdmin}
          isNotOwner={isNotOwner}
          onStarted={setPending}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function AddressStep({ currentEmail, noPassword, providers, isAdmin, isNotOwner, onStarted, onClose }) {
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState(null);
  const [refused, setRefused] = useState({}); // what the server said, under the box it is about
  const { online, pending, run } = useGatedMutation({
    offlineMessage: OFFLINE,
    errorMessage: "Couldn't send a code. Try again.",
    showServerMessage: true,
    // In the sheet, because a toast is behind it: 403 is the password, 409 an address already in use.
    onError: (message, error) => {
      if (error?.status === 403 && !noPassword) setRefused({ password: message });
      else if (error?.status === 409) setRefused({ email: message });
      else setLocalError(message);
    },
  });

  const trimmed = newEmail.trim();
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  const same = trimmed.toLowerCase() === (currentEmail ?? '').toLowerCase();

  function check() {
    if (!looksLikeEmail) {
      setLocalError('Enter the new email address.');
      return false;
    }
    if (same) {
      setLocalError("That's already your email.");
      return false;
    }
    setLocalError(null);
    setRefused({});
    return true;
  }

  async function send(proof) {
    const result = await run(() => startEmailChange({ newEmail: trimmed, ...proof }))();
    if (result) onStarted(result);
  }

  function onSubmit(e) {
    e.preventDefault();
    if (pending) return;
    if (!check()) return;
    if (!password) {
      setLocalError('Enter your current password.');
      return;
    }
    return send({ currentPassword: password });
  }

  return (
    <form onSubmit={onSubmit}>
      <p style={introStyle}>
        You sign in as <strong>{currentEmail}</strong>. We&rsquo;ll send a code to the new address, and
        nothing changes until you enter it.
      </p>

      <label htmlFor="new-email" style={fieldLabelStyle}>New email</label>
      <Input
        id="new-email"
        type="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        maxLength={FIELD_LIMITS.email}
        value={newEmail}
        onChange={(e) => {
          setNewEmail(e.target.value);
          // An error is about what was there when Change was tapped; editing answers it (Duet,
          // 2026-12-18: "Enter your current password." stayed up beside the browser's own email hint).
          setLocalError(null);
          setRefused({});
        }}
        error={refused.email}
        errorRole="alert"
      />

      {!noPassword && (
        <>
          <label htmlFor="email-change-password" style={{ ...fieldLabelStyle, marginTop: 'var(--space-4)' }}>
            Current password
          </label>
          <PasswordInput
            id="email-change-password"
            autoComplete="current-password"
            maxLength={FIELD_LIMITS.password}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setLocalError(null);
              setRefused({});
            }}
            error={refused.password}
            errorRole="alert"
          />
        </>
      )}

      {/* Said before they commit, the way the password card does: other devices signing out is
          the part people are surprised by. */}
      <p style={noticeStyle}>
        You&rsquo;ll stay signed in here. Other devices and connected AI apps will need to sign in again,
        and we&rsquo;ll tell your current address about the change.
        {isNotOwner && ' The account owner and trusted members can see the address you sign in with.'}
      </p>
      {/* Admin access follows the server's list of admin addresses, not the login, so moving off a
          listed address ends it. Only an admin sees this, and only an admin needs to. */}
      {isAdmin && (
        <p style={{ ...noticeStyle, color: 'var(--color-danger)' }}>
          This login has admin access because of its address. A new address that isn&rsquo;t on the admin
          list will lose admin access.
        </p>
      )}

      {localError && <div role="alert" style={errorStyle}>{localError}</div>}
      <div style={{ marginTop: 'var(--space-4)' }}><OfflineNotice message={OFFLINE} /></div>

      {noPassword ? (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <ProviderButtons
            only={providers}
            verb="Confirm with"
            disabled={!online || pending || !looksLikeEmail}
            onToken={(provider, token) => {
              if (!check()) return;
              return send({ reconfirmation: { provider, idToken: token.idToken, nonce: token.nonce } });
            }}
            onError={(err) => setLocalError(err?.signInFailure
              ? err.message
              : "Couldn't reach the sign-in service. Try again.")}
          />
          <Button type="button" variant="quiet" onClick={onClose} fullWidth style={{ marginTop: 'var(--space-3)' }}>
            Cancel
          </Button>
        </div>
      ) : (
        <div style={buttonRowStyle}>
          <Button type="button" variant="quiet" onClick={onClose} style={{ flex: 1 }}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!online} aria-busy={pending || undefined} style={{ flex: 1 }}>
            {pending ? 'Sending…' : 'Send code'}
          </Button>
        </div>
      )}
    </form>
  );
}

function CodeStep({ pending, onResent, onDifferentEmail, onConfirmed, onCancelled, confirmEmailChange }) {
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState(null);
  const [error, setError] = useState(null);
  const { online, pending: busy, run } = useGatedMutation({
    offlineMessage: OFFLINE,
    showServerMessage: true,
    // In the sheet, because a toast is behind it: 403 is the code itself.
    onError: (message, err) => (err?.status === 403 ? setCodeError(message) : setError(message)),
  });
  const secondsLeft = useSecondsUntil(pending.resendAvailableAt);

  async function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setCodeError('Enter the 6-digit code.');
      return;
    }
    const done = await run(async () => {
      await confirmEmailChange({ code });
      return true;
    }, { errorMessage: "Couldn't change your email. Try again." })();
    if (done) onConfirmed();
  }

  async function resend() {
    setError(null);
    const result = await run(() => resendEmailChangeCode(), {
      errorMessage: "Couldn't send a new code. Try again.",
    })();
    if (result) {
      setCode('');
      setCodeError(null);
      onResent(result);
    }
  }

  async function cancel() {
    const done = await run(async () => {
      await cancelEmailChange();
      return true;
    }, { errorMessage: "Couldn't cancel. Try again." })();
    if (done) onCancelled();
  }

  return (
    <form onSubmit={onSubmit}>
      <p style={introStyle}>
        We sent a 6-digit code to <strong>{pending.newEmail}</strong>. Enter it to finish the change.
      </p>

      <label htmlFor="email-change-code" style={fieldLabelStyle}>Code</label>
      <CodeInput
        id="email-change-code"
        value={code}
        onChange={(next) => {
          setCode(next);
          setCodeError(null);
          setError(null);
        }}
        error={codeError ?? undefined}
        errorRole="alert"
        invalid={Boolean(codeError)}
      />

      {error && <div role="alert" style={errorStyle}>{error}</div>}
      <div style={{ marginTop: 'var(--space-4)' }}><OfflineNotice message={OFFLINE} /></div>

      <div style={buttonRowStyle}>
        <Button type="button" onClick={cancel} disabled={!online} style={{ flex: 1 }}>
          Cancel change
        </Button>
        <Button type="submit" variant="primary" disabled={!online} aria-busy={busy || undefined} style={{ flex: 1 }}>
          {busy ? 'Confirming…' : 'Confirm'}
        </Button>
      </div>

      <div style={linksRowStyle}>
        <Button type="button" variant="ghost" size="sm" onClick={resend} disabled={!online || secondsLeft > 0}>
          {secondsLeft > 0 ? `Send a new code in ${formatRestTime(secondsLeft)}` : 'Send a new code'}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDifferentEmail}>
          Use a different email
        </Button>
      </div>
    </form>
  );
}

function useSecondsUntil(isoInstant) {
  const target = isoInstant ? Date.parse(isoInstant) : 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!target || target <= Date.now()) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [target]);
  return Math.max(0, Math.ceil((target - now) / 1000));
}

const introStyle = {
  margin: '0 0 var(--space-4)',
  fontSize: 14,
  lineHeight: 1.5,
  color: 'var(--color-muted)',
  overflowWrap: 'anywhere',
};

const fieldLabelStyle = {
  display: 'block',
  marginBottom: 6,
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--color-muted)',
};

const noticeStyle = {
  margin: '18px 0 0',
  fontSize: 13,
  lineHeight: 1.5,
  color: 'var(--color-muted)',
};

const errorStyle = {
  marginTop: 12,
  fontSize: 14,
  color: 'var(--color-danger)',
};

const buttonRowStyle = { display: 'flex', gap: 10, marginTop: 20 };

const linksRowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
  marginTop: 'var(--space-3)',
};
