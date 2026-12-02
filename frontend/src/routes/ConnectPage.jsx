import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { isOfflineError } from '../api/client';
import { queryKeys } from '../api/queryKeys';
import { approveAiConnectRequest, denyAiConnectRequest, lookupAiConnectRequest } from '../api/aiConnect';
import { useGatedMutation } from '../hooks/useGatedMutation';
import { rememberAfterSignIn } from '../lib/afterSignIn';
import Spinner from '../components/shared/Spinner';
import Button from '../components/shared/Button';
import { authCardStyle, authPageStyle, errorBannerStyle } from '../components/auth/authStyles';

// Where Claude or ChatGPT sends someone to connect Huddle (docs/architecture/ai-connector.md).
// The AI app's own server opened /oauth/authorize, which parked the request in the database and
// redirected here with its key; this page signs the person in with the app's ordinary sign-in, asks
// whose training to share, and hands the browser back to the AI app with a one-time code.
//
// ⚠️ Online-only, with no offline equivalent and no queueing -- approving MINTS a credential for the
// AI app, the same argument as accepting an invitation (resilience.md's register). The whole screen
// is gated on a LIVE lookup, because the question it asks (which app, which people) cannot be
// answered from anything cached. A lookup that could not reach Huddle says so and offers a retry; it
// must never be reported as an expired request, which would send somebody back to start over for a
// request that is still good.
//
// Who can be shared is the server's answer (`people`): exactly the people this login can log for.
// "You" is ticked; everyone else starts unticked, so nobody is shared without a choice.
export default function ConnectPage() {
  const [searchParams] = useSearchParams();
  const requestKey = searchParams.get('request') || '';
  const { status } = useAuth();

  if (!requestKey) {
    return (
      <Frame title="Connect an AI app">
        <p style={mutedStyle}>Start from Claude or ChatGPT: add Huddle as a connector there, and it will send you here.</p>
      </Frame>
    );
  }
  if (status === 'loading') {
    return (
      <Frame title="Connect an AI app">
        <Spinner />
      </Frame>
    );
  }
  if (status !== 'authenticated') {
    rememberAfterSignIn(`/connect?request=${requestKey}`);
    return (
      <Navigate
        to="/login"
        replace
        state={{ message: 'Sign in to Huddle to choose what your AI app can read.' }}
      />
    );
  }
  return <Consent requestKey={requestKey} />;
}

function Consent({ requestKey }) {
  const lookup = useQuery({
    queryKey: queryKeys.aiConnectRequest(requestKey),
    queryFn: () => lookupAiConnectRequest(requestKey),
    // A 404 is final (expired or used); anything else is the connection, and the button below retries.
    retry: (count, error) => isOfflineError(error) && count < 2,
    staleTime: Infinity,
  });

  if (lookup.isPending) {
    return (
      <Frame title="Connect an AI app">
        <Spinner />
      </Frame>
    );
  }
  if (lookup.isError) {
    const unreachable = isOfflineError(lookup.error);
    return (
      <Frame title="Connect an AI app">
        <p role="alert" style={errorBannerStyle}>
          {unreachable
            ? "Couldn't reach Huddle. Check your connection, then try again."
            : lookup.error?.message || 'This connection request has expired. Start again from Claude or ChatGPT.'}
        </p>
        {unreachable && (
          <Button variant="primary" fullWidth onClick={() => lookup.refetch()}>
            Try again
          </Button>
        )}
      </Frame>
    );
  }
  return <ConsentForm requestKey={requestKey} details={lookup.data} />;
}

function ConsentForm({ requestKey, details }) {
  const [chosen, setChosen] = useState(() => new Set(details.people.filter((p) => p.you).map((p) => p.id)));
  const { run } = useGatedMutation({
    offlineMessage: 'Connecting an AI app needs a connection.',
    errorMessage: "That didn't go through. Try again.",
    showServerMessage: true,
  });

  const app = details.appName;
  const toggle = (id) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allow = run(async () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const { redirectUrl } = await approveAiConnectRequest(requestKey, [...chosen], timeZone);
    window.location.assign(redirectUrl);
  });
  const deny = run(async () => {
    const { redirectUrl } = await denyAiConnectRequest(requestKey);
    window.location.assign(redirectUrl);
  });

  if (!details.included) {
    return (
      <Frame title={`Connect ${app} to Huddle`}>
        <p style={bodyStyle}>AI connections are part of Huddle Plus.</p>
        <p style={mutedStyle}>
          Plus lets {app} read the training you choose, so you can ask about progress, records and what to do next.
        </p>
        <div style={buttonRowStyle}>
          <Link to="/app/billing" className="btn btn-primary btn-md btn-full pressable">
            See what Plus includes
          </Link>
          <Button fullWidth onClick={deny}>
            Cancel
          </Button>
        </div>
      </Frame>
    );
  }

  return (
    <Frame title={`Connect ${app} to Huddle`}>
      <p style={bodyStyle}>
        {app} will be able to <strong>read</strong> the training you choose below
        {details.householdName ? ` from ${details.householdName}` : ''}. It can&rsquo;t change anything.
      </p>

      <fieldset style={fieldsetStyle}>
        <legend style={legendStyle}>Whose training can {app} read?</legend>
        {details.people.map((person) => (
          <label key={person.id} className="pressable" style={personRowStyle}>
            <input
              type="checkbox"
              checked={chosen.has(person.id)}
              onChange={() => toggle(person.id)}
              style={{ width: 22, height: 22 }}
            />
            <span>
              {person.name}
              {person.you && <span style={mutedInlineStyle}> (you)</span>}
            </span>
          </label>
        ))}
        {!details.sharesOthers && (
          <p style={mutedStyle}>On this plan an AI app reads only your own training.</p>
        )}
      </fieldset>

      <p style={mutedStyle}>
        Only share what you allow. {app} keeps what it reads under its own privacy policy. You can disconnect any time
        in Settings, under Connected AI apps.
      </p>
      {details.callbackHost && (
        <p style={mutedStyle}>Afterwards you&rsquo;ll go back to {details.callbackHost}.</p>
      )}

      <div style={buttonRowStyle}>
        <Button variant="primary" fullWidth onClick={allow} disabled={chosen.size === 0}>
          Allow
        </Button>
        <Button fullWidth onClick={deny}>
          Cancel
        </Button>
      </div>
    </Frame>
  );
}

function Frame({ title, children }) {
  return (
    <div style={authPageStyle}>
      <div style={authCardStyle}>
        <h1 style={titleStyle}>{title}</h1>
        {children}
      </div>
    </div>
  );
}

const titleStyle = { fontSize: 'var(--text-xl)', fontWeight: 700, margin: '0 0 var(--space-3)' };
const bodyStyle = { fontSize: 'var(--text-md)', margin: '0 0 var(--space-3)' };
const mutedStyle = { fontSize: 'var(--text-sm)', color: 'var(--color-muted)', margin: '0 0 var(--space-3)' };
const mutedInlineStyle = { color: 'var(--color-muted)' };
const fieldsetStyle = { border: 'none', padding: 0, margin: '0 0 var(--space-5)' };
const legendStyle = { fontWeight: 600, marginBottom: 'var(--space-2)', padding: 0 };
const personRowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-3)',
  minHeight: 44,
  fontSize: 'var(--text-md)',
  cursor: 'pointer',
};
const buttonRowStyle = { display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' };
