import { useQueryClient } from '@tanstack/react-query';
import SectionLabel from '../shared/SectionLabel';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import Skeleton from '../shared/Skeleton';
import ProviderButtons, { ProviderLogo } from '../auth/ProviderButtons';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useSignInMethods } from '../../hooks/useSignInMethods';
import { queryKeys } from '../../api/queryKeys';
import { connectSignInMethod } from '../../api/socialSignIn';
import { availableSignInProviders } from '../../lib/native';

const NAMES = { apple: 'Apple', google: 'Google', test: 'Test provider' };

/**
 * "Sign in with": which Apple / Google accounts can sign in to MY login, and connecting or
 * disconnecting one. Every role sees it for their own login (MANAGE_OWN_SIGN_IN_METHODS); there is
 * no way to touch anyone else's, for the reason an owner can't set a member's password.
 *
 * Holds its place while the methods first load, and renders nothing at all where there is nothing to show
 * (no provider configured here and none connected) -- so production, until launch, is unchanged.
 *
 * Both writes are online-only: connecting needs the provider's sheet, and disconnecting MINTS a
 * replacement session (it signs out every other device), so there is nothing to queue.
 */
export default function SignInMethodsSection() {
  const { user, disconnectSignInMethod } = useAuth();
  const { showToast, openConfirm } = useUI();
  const queryClient = useQueryClient();
  const { data, isLoading } = useSignInMethods();
  const { online, pending, run } = useGatedMutation({ showServerMessage: true });

  if (!data) {
    // Only while the first read is on its way, and only where there will be something to show: the rest
    // of Profile was pushed down when it landed.
    const buttons = availableSignInProviders().length;
    if (!isLoading || buttons === 0) return null;
    return (
      <>
        <SectionLabel>Sign in with</SectionLabel>
        <div style={cardStyle}>
          <Skeleton width="70%" height={18} style={{ marginBottom: 'var(--space-3)' }} />
          <Skeleton height={buttons * 44 + (buttons - 1) * 12} radius={10} />
        </div>
      </>
    );
  }
  const connected = data.connected ?? [];
  const connectedProviders = connected.map((c) => c.provider);
  const offerable = availableSignInProviders().filter(
    (p) => (data.available ?? []).includes(p) && !connectedProviders.includes(p),
  );
  if (connected.length === 0 && offerable.length === 0) return null;

  const onlyWayIn = !data.hasPassword && connected.length === 1;

  const connect = (provider, token) =>
    run(
      async () => {
        const updated = await connectSignInMethod(provider, { idToken: token.idToken, nonce: token.nonce });
        queryClient.setQueryData(queryKeys.signInMethods(user?.id), updated);
        showToast(`${NAMES[provider]} connected. You can sign in with it now.`);
      },
      {
        offlineMessage: 'Connecting needs a connection.',
        errorMessage: `Couldn't connect ${NAMES[provider]}.`,
      },
    )();

  const disconnect = (provider) =>
    openConfirm(
      `You'll stay signed in here, and every other device signed in as you will be signed out.`,
      run(
        async () => {
          await disconnectSignInMethod(provider);
          await queryClient.invalidateQueries({ queryKey: queryKeys.signInMethods(user?.id) });
          showToast(`${NAMES[provider]} disconnected.`);
        },
        {
          offlineMessage: 'Disconnecting needs a connection.',
          errorMessage: `Couldn't disconnect ${NAMES[provider]}.`,
        },
      ),
      { title: `Disconnect ${NAMES[provider]}?`, confirmLabel: 'Disconnect' },
    );

  return (
    <>
      <SectionLabel>Sign in with</SectionLabel>
      <div style={cardStyle}>
        {connected.map((c) => (
          <div key={c.provider} style={rowStyle}>
            <ProviderAbout provider={c.provider}>
              {onlyWayIn
                ? 'Your only way to sign in. Set a password before disconnecting it.'
                : `Connected · since ${formatDate(c.connectedAt)}`}
            </ProviderAbout>
            {!onlyWayIn && (
              <OfflineDisabledWrap message="Disconnecting needs a connection.">
                <button
                  type="button"
                  className="pressable"
                  disabled={!online || pending}
                  onClick={() => disconnect(c.provider)}
                  style={linkStyle}
                  aria-label={`Disconnect ${NAMES[c.provider] ?? c.provider}`}
                >
                  Disconnect
                </button>
              </OfflineDisabledWrap>
            )}
          </div>
        ))}
        {offerable.length > 0 && (
          <div className="provider-offer">
            <div className="provider-offer-hint">
              Sign in with one tap. Your password keeps working too.
            </div>
            <OfflineDisabledWrap message="Connecting needs a connection.">
              <ProviderButtons
                only={offerable}
                // "Continue with Apple / Google", the providers' own wording (Duet loop 5, N27);
                // Google's rendered button draws its continue_with text to match.
                verb="Continue with"
                describe={(provider) => <ProviderAbout provider={provider}>Not connected</ProviderAbout>}
                disabled={!online || pending}
                onToken={connect}
                onError={(err) => showToast(err?.signInFailure ? err.message : "Couldn't reach the sign-in service. Try again.")}
              />
            </OfflineDisabledWrap>
          </div>
        )}
      </div>
    </>
  );
}

// A provider's mark, name and state: the left half of its row, connected or not.
function ProviderAbout({ provider, children }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <ProviderLogo provider={provider} size={18} />
        <span>{NAMES[provider] ?? provider}</span>
      </div>
      <div style={hintStyle}>{children}</div>
    </div>
  );
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

const cardStyle = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
  padding: 'var(--space-4)',
  marginBottom: 'var(--space-6)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-3)',
};

const rowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-4)' };
const labelStyle = { fontSize: 15, fontWeight: 600 };
const hintStyle = { fontSize: 13, color: 'var(--color-muted)', marginTop: 2 };
const linkStyle = {
  background: 'none',
  border: 'none',
  padding: 0,
  minHeight: 44,
  color: 'var(--color-accent-text)',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
};
