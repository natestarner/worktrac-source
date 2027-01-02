import { useState } from 'react';
import SectionLabel from '../shared/SectionLabel';
import Modal from '../shared/Modal';
import { cancelButtonStyle } from '../shared/ConfirmDialog';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import OfflineNotice from '../shared/OfflineNotice';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useSignInMethods } from '../../hooks/useSignInMethods';
import ProviderButtons from '../auth/ProviderButtons';
import PasswordInput from '../shared/PasswordInput';

/**
 * "Change your password", for whoever is signed in.
 *
 * <p>Shown to every role, and that is the point rather than an oversight. Before member logins the
 * app had no such screen at all — changing a password meant using forgot-password like a stranger.
 * That was tolerable when a household had one login; it is not once a teenager has their own,
 * because the alternative routes them through an email a parent may well be able to read.
 *
 * ⚠️ There is deliberately no owner-side counterpart anywhere in the app. An owner may invite,
 * revoke and unlock — never set somebody's password — because an owner who can set a member's
 * password can impersonate them. The transparency line directly above this section promises
 * exactly that; if a control to set another person's password is ever added, that sentence has to
 * change in the same commit.
 */
export default function ChangePasswordSection() {
  const { changeOwnPassword, setFirstPassword } = useAuth();
  const { showToast } = useUI();
  const [open, setOpen] = useState(false);
  // Unknown (not loaded, or offline on a device that never loaded it) reads as "has a password":
  // exactly what this section always showed. The server's NO_PASSWORD answer corrects it.
  const { data: methods } = useSignInMethods();
  const noPassword = methods?.hasPassword === false;
  const connected = (methods?.connected ?? []).map((c) => c.provider);

  if (noPassword) {
    return (
      <>
        <SectionLabel>Password</SectionLabel>
        <div style={cardStyle}>
          <div style={rowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={labelStyle}>No password yet</div>
              <div style={hintStyle}>
                You sign in with Apple or Google. Add a password to sign in with your email too.
              </div>
            </div>
            <OfflineDisabledWrap message="Setting a password needs a connection.">
              <button onClick={() => setOpen(true)} style={linkStyle}>
                Set a password
              </button>
            </OfflineDisabledWrap>
          </div>
        </div>
        {open && (
          <SetPasswordModal
            providers={connected}
            onClose={() => setOpen(false)}
            onSet={() => {
              setOpen(false);
              showToast('Password set. You can sign in with your email and it now.');
            }}
            setFirstPassword={setFirstPassword}
          />
        )}
      </>
    );
  }

  return (
    <>
      <SectionLabel>Password</SectionLabel>
      <div style={cardStyle}>
        <div style={rowStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={labelStyle}>Your password</div>
            <div style={hintStyle}>
              Changing it signs you out everywhere else.
            </div>
          </div>
          {/* Online-only: this mints a session token, so there is nothing to queue and nothing
              cached behind it -- the same reason switching household is Tier-3. */}
          <OfflineDisabledWrap message="Changing your password needs a connection.">
            <button onClick={() => setOpen(true)} style={linkStyle}>
              Change
            </button>
          </OfflineDisabledWrap>
        </div>
      </div>

      {open && (
        <ChangePasswordModal
          onClose={() => setOpen(false)}
          onChanged={() => {
            setOpen(false);
            showToast('Password changed');
          }}
          changeOwnPassword={changeOwnPassword}
        />
      )}
    </>
  );
}

function ChangePasswordModal({ onClose, onChanged, changeOwnPassword }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState(null);
  const [wrongCurrent, setWrongCurrent] = useState(null);

  const { online, pending, run } = useGatedMutation();

  const submit = run(
    async () => {
      await changeOwnPassword({ currentPassword, newPassword });
      onChanged();
    },
    {
      offlineMessage: 'Changing your password needs a connection.',
      errorMessage: "Couldn't change your password.",
      // The refusals here are ones only the person can act on -- "that isn't your current
      // password", and the lockout after too many tries. Replacing either with a generic message
      // would send somebody looking for a connection problem that does not exist.
      showServerMessage: true,
      // Beside the box, or above the buttons: a toast is behind the sheet, and gone in seconds.
      onError: (message, error) => (error?.status === 403 ? setWrongCurrent(message) : setLocalError(message)),
    },
  );

  // Checked here rather than server-side because it is not a rule about the credential -- the
  // server has no second field to compare against, and shouldn't: sending a typo'd password twice
  // is a typing mistake, not an invalid request.
  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const tooShort = newPassword.length > 0 && newPassword.length < 8;
  const canSubmit =
    currentPassword.length > 0 && newPassword.length >= 8 && newPassword === confirmPassword;

  function onSubmit(e) {
    e.preventDefault();
    if (!canSubmit) {
      // The two under the fields say it themselves, so this is only for what they don't cover.
      setLocalError(!currentPassword || !newPassword || !confirmPassword ? 'Fill in all three fields.' : null);
      return;
    }
    setLocalError(null);
    setWrongCurrent(null);
    submit();
  }

  return (
    <Modal title="Change your password" onClose={onClose}>
      <form onSubmit={onSubmit}>
        <label htmlFor="current-password" style={fieldLabelStyle}>Current password</label>
        <PasswordInput
          id="current-password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => {
            setCurrentPassword(e.target.value);
            setWrongCurrent(null);
          }}
          error={wrongCurrent ?? undefined}
          errorRole="alert"
        />

        <label htmlFor="new-password" style={{ ...fieldLabelStyle, marginTop: 'var(--space-4)' }}>
          New password
        </label>
        <PasswordInput
          id="new-password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          error={tooShort ? 'Use at least 8 characters.' : undefined}
        />

        <label htmlFor="confirm-password" style={{ ...fieldLabelStyle, marginTop: 'var(--space-4)' }}>
          Confirm new password
        </label>
        <PasswordInput
          id="confirm-password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={mismatch ? "Those don't match." : undefined}
        />

        {/* Said before they commit, not after: this is the part people are surprised by, and the
            surprise costs them a re-login on every other device they own. */}
        <p style={noticeStyle}>
          You&rsquo;ll stay signed in here. Every other device signed in as you will be signed out.
        </p>

        {localError && <div role="alert" style={errorStyle}>{localError}</div>}

        <div style={{ marginTop: 20 }}>
          <OfflineNotice message="Changing your password needs a connection." />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" onClick={onClose} style={cancelButtonStyle}>
            Cancel
          </button>
          <button type="submit" disabled={!online || pending} style={{ ...primaryButtonStyle, opacity: online ? 1 : 0.5 }}>
            {pending ? 'Changing…' : 'Change password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * The FIRST password on an Apple / Google login. There is no current password to prove, so the
 * person confirms with a provider already connected to this login instead -- a session alone proves
 * a device, not a person (the server enforces this; POST /api/user/password/initial).
 */
function SetPasswordModal({ providers, onClose, onSet, setFirstPassword }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState(null);
  const { online, pending, run } = useGatedMutation();

  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const tooShort = newPassword.length > 0 && newPassword.length < 8;
  const ready = newPassword.length >= 8 && newPassword === confirmPassword;

  function confirmAndSet(provider, token) {
    if (!ready) {
      setLocalError('Enter a new password of at least 8 characters, twice.');
      return;
    }
    setLocalError(null);
    run(
      async () => {
        await setFirstPassword({
          newPassword,
          reconfirmation: { provider, idToken: token.idToken, nonce: token.nonce },
        });
        onSet();
      },
      {
        offlineMessage: 'Setting a password needs a connection.',
        errorMessage: "Couldn't set your password.",
        showServerMessage: true,
        onError: setLocalError,
      },
    )();
  }

  return (
    <Modal title="Set a password" onClose={onClose}>
      <label htmlFor="first-password" style={fieldLabelStyle}>New password</label>
      <PasswordInput
        id="first-password"
        autoComplete="new-password"
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        error={tooShort ? 'Use at least 8 characters.' : undefined}
      />
      <label htmlFor="first-password-confirm" style={{ ...fieldLabelStyle, marginTop: 'var(--space-4)' }}>
        Confirm new password
      </label>
      <PasswordInput
        id="first-password-confirm"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        error={mismatch ? "Those don't match." : undefined}
      />
      <p style={noticeStyle}>
        To make sure it&rsquo;s you, confirm with the account you sign in with. Every other device signed
        in as you will be signed out.
      </p>
      {localError && <div role="alert" style={errorStyle}>{localError}</div>}
      <div style={{ marginTop: 'var(--space-4)' }}>
        <OfflineNotice message="Setting a password needs a connection." />
        <ProviderButtons
          only={providers}
          verb="Confirm with"
          disabled={!online || pending || !ready}
          onToken={confirmAndSet}
          onError={(err) => setLocalError(err?.signInFailure ? err.message : "Couldn't reach the sign-in service. Try again.")}
        />
      </div>
      <button type="button" onClick={onClose} style={{ ...cancelButtonStyle, width: '100%', marginTop: 'var(--space-3)' }}>
        Cancel
      </button>
    </Modal>
  );
}

const cardStyle = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  padding: 'var(--space-4) var(--space-5)', // its words start where the other cards' do
  marginBottom: 'var(--space-6)',
};

const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-4)',
};

const labelStyle = { fontSize: 15, fontWeight: 600 };

const hintStyle = { fontSize: 13, color: 'var(--color-muted)', marginTop: 2 };

const linkStyle = {
  background: 'none',
  border: 'none',
  padding: 0,
  // 44px to tap, as Profile's other Change buttons have (ProfileTab.jsx).
  minHeight: 44,
  color: 'var(--color-accent-text)',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
};

// Matches ImportDataModal's and PeopleSection's field label -- not the uppercase section-label
// idiom, which belongs to <SectionLabel> and marks a heading above a group of content.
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

const primaryButtonStyle = {
  flex: 1,
  padding: '12px 16px',
  borderRadius: 'var(--radius-md)',
  border: 'none',
  background: 'var(--color-accent-strong)',
  color: '#fff',
  fontSize: 15,
  fontWeight: 700,
  cursor: 'pointer',
};
