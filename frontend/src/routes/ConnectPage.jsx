import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { isOfflineError } from '../api/client';
import { queryKeys } from '../api/queryKeys';
import { approveAiConnectRequest, denyAiConnectRequest, lookupAiConnectRequest } from '../api/aiConnect';
import { useGatedMutation } from '../hooks/useGatedMutation';
import { rememberAfterSignIn } from '../lib/afterSignIn';
import { deviceTimeZone } from '../utils/datetime';
import Spinner from '../components/shared/Spinner';
import Button from '../components/shared/Button';
import AiAppTile from '../components/shared/AiAppLogo';
import { IconCheck, IconClose, IconLink, IconLock } from '../components/shared/icons';
import { authCardStyle, authPageStyle, errorBannerStyle } from '../components/auth/authStyles';

// Where an AI app (Claude, ChatGPT, Grok) sends someone to connect Huddle (docs/architecture/ai-connector.md).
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
//
// The layout is the one people already trust from "Sign in with Google" and GitHub's app consent:
// the two marks linked at the top, who is signed in, what the app CAN and CAN'T do, then the
// choice. The marks come from the server's `appKind`, never the app's self-chosen name, so an app
// on this computer gets a laptop, not Claude's spark (AiAppLogo.jsx).
export default function ConnectPage() {
  const [searchParams] = useSearchParams();
  const requestKey = searchParams.get('request') || '';
  const { status } = useAuth();

  if (!requestKey) {
    return (
      <Frame title="Connect an AI app">
        <p style={mutedStyle}>Start from your AI app (Claude, ChatGPT or Grok): add Huddle as a connector there, and it will send you here.</p>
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
            : lookup.error?.message || 'This connection request has expired. Start again from your AI app.'}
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
  const { user } = useAuth();
  const [chosen, setChosen] = useState(() => new Set(details.people.filter((p) => p.you).map((p) => p.id)));
  // "I'm 18 or older": starts unticked for everyone, and the server refuses without it.
  const [adult, setAdult] = useState(false);
  const { run } = useGatedMutation({
    offlineMessage: 'Connecting an AI app needs a connection.',
    errorMessage: "That didn't go through. Try again.",
    showServerMessage: true,
  });

  const app = details.appName;
  const kind = details.appKind;
  const toggle = (id) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allow = run(async () => {
    const timeZone = deviceTimeZone() || 'UTC';
    const { redirectUrl } = await approveAiConnectRequest(requestKey, [...chosen], timeZone, adult);
    window.location.assign(redirectUrl);
  });
  const deny = run(async () => {
    const { redirectUrl } = await denyAiConnectRequest(requestKey);
    window.location.assign(redirectUrl);
  });

  // "Signed in as nate@… · The Starners": which identity and household this grant comes from, the
  // first thing a careful person checks on a consent screen.
  const who = [user?.email ? `Signed in as ${user.email}` : null, details.householdName].filter(Boolean).join(' · ');

  if (!details.included) {
    return (
      <Frame title={`Connect ${app} to Huddle`} kind={kind} subtitle={who}>
        <p style={bodyStyle}>AI connections are part of Huddle Plus.</p>
        <p style={mutedStyle}>
          Plus lets {app} read the training you choose, so you can ask about progress, records and what to do next.
        </p>
        <div style={buttonRowStyle}>
          <Link to="/app/billing" className="btn btn-primary btn-md btn-full pressable">
            See what Plus includes
          </Link>
          <Button variant="quiet" fullWidth onClick={deny}>
            Cancel
          </Button>
        </div>
      </Frame>
    );
  }

  return (
    <Frame title={`Connect ${app} to Huddle`} kind={kind} subtitle={who}>
      <div className="ai-consent">
        <div className="ai-scope">
          <div>
            <p className="ai-scope__head">{app} will be able to</p>
            <ul className="ai-scope__list">
              <Scope yes>Read the workouts, sets and notes of the people you choose below</Scope>
              <Scope yes>Read their records, routines and body-weight check-ins</Scope>
              <Scope yes>Look up how Huddle works, to answer questions about the app</Scope>
            </ul>
          </div>
          <div>
            <p className="ai-scope__head">{app} can&rsquo;t</p>
            <ul className="ai-scope__list">
              <Scope>Log, change or delete anything</Scope>
              <Scope>See email addresses, passwords or payment details</Scope>
            </ul>
          </div>
        </div>

        <fieldset className="ai-people">
          <legend className="ai-people__legend">Whose training can {app} read?</legend>
          <div className="ai-people__list">
            {details.people.map((person) => (
              <label key={person.id} className="ai-person pressable">
                <input type="checkbox" checked={chosen.has(person.id)} onChange={() => toggle(person.id)} />
                <span className="ai-person__avatar" aria-hidden="true">
                  {person.name.trim().slice(0, 1).toUpperCase()}
                </span>
                <span>
                  {person.name}
                  {person.you && <span className="ai-person__you"> (you)</span>}
                </span>
              </label>
            ))}
          </div>
          {!details.sharesOthers && (
            <p style={{ ...mutedStyle, marginTop: 'var(--space-2)' }}>
              On this plan an AI app reads only your own training.
            </p>
          )}
        </fieldset>

        <label className="ai-adult">
          <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
          <span>I&rsquo;m 18 or older</span>
        </label>

        <div style={buttonRowStyle}>
          <Button variant="primary" fullWidth onClick={allow} disabled={chosen.size === 0 || !adult}>
            Allow
          </Button>
          <Button variant="quiet" fullWidth onClick={deny}>
            Cancel
          </Button>
        </div>

        <div className="ai-consent__footer">
          <IconLock size={14} style={{ display: 'block', flexShrink: 0, marginTop: 1 }} />
          <div>
            <p>
              Only share what you allow. You can disconnect any time in App Settings, under Connected AI apps.{' '}
              {app} keeps what it reads under its own privacy policy.
            </p>
            {details.callbackHost && <p>Afterwards you&rsquo;ll go back to {details.callbackHost}.</p>}
          </div>
        </div>
      </div>
    </Frame>
  );
}

function Scope({ yes = false, children }) {
  return (
    <li className="ai-scope__item">
      <span className={`ai-scope__icon ai-scope__icon--${yes ? 'yes' : 'no'}`} aria-hidden="true">
        {yes ? <IconCheck size={12} strokeWidth={3} /> : <IconClose size={12} strokeWidth={3} />}
      </span>
      <span>{children}</span>
    </li>
  );
}

// The AI app ── 🔗 ── Huddle: the marks in the order the heading reads them ("Connect Claude to
// Huddle"). Decorative: the heading below names both.
function LinkedPair({ kind }) {
  return (
    <div className="ai-link-pair" aria-hidden="true">
      <AiAppTile kind={kind} size={64} className="ai-link-pair__left" />
      <span className="ai-link-pair__bridge">
        <span className="ai-link-pair__line" />
        <span className="ai-link-pair__badge">
          <IconLink size={15} strokeWidth={2.5} />
        </span>
      </span>
      <AiAppTile kind="huddle" size={64} className="ai-link-pair__right" />
    </div>
  );
}

function Frame({ title, kind, subtitle, children }) {
  return (
    <div style={authPageStyle}>
      <div style={authCardStyle}>
        {kind && <LinkedPair kind={kind} />}
        <h1 className="ai-consent__title" style={subtitle ? undefined : { marginBottom: 'var(--space-3)' }}>
          {title}
        </h1>
        {subtitle && <p className="ai-consent__who">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

const bodyStyle = { fontSize: 'var(--text-md)', margin: '0 0 var(--space-3)' };
const mutedStyle = { fontSize: 'var(--text-sm)', color: 'var(--color-muted)', margin: '0 0 var(--space-3)' };
const buttonRowStyle = { display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' };
