import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { queryKeys } from '../../api/queryKeys';
import { disconnectAiConnection, listAiConnections } from '../../api/aiConnect';
import { getApiUrl } from '../../config';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import { formatWhole } from '../../utils/formatSet';
import { planIncludes } from '../../utils/planFeatures';
import SectionLabel from '../shared/SectionLabel';
import Card from '../shared/Card';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import PlusUpsell from '../shared/PlusUpsell';
import Skeleton from '../shared/Skeleton';
import AiAppTile from '../shared/AiAppLogo';
import { IconCopy } from '../shared/icons';

// "Connected AI apps": Claude, ChatGPT and Grok connections to this household (docs/architecture/ai-connector.md).
//
// One row per app, each with its mark, so the section says what is AVAILABLE before anything is
// connected and what IS connected after: every named app (APPS) always has a row (a "Set up" button
// that opens that app's steps and the address to paste, or the connection itself), and any other
// connection of this login's (an app on this computer) gets its own row beneath them.
//
// Three lists from the server, so nobody is shared behind their back:
//   - yours: the connections this login made, with whose training each reads;
//   - in this household: everyone else's, shown to the OWNER only (a child's own included);
//   - "Your workouts are included in …": other logins' connections that include this person.
// Every login sees the section, not only the owner: a member can connect their own training, and
// anyone included must be able to see it (the handbook says so).
//
// Rendered only while the connector is on (/me's client.aiConnections), so switching the feature off
// hides it without a release.
//
// ⚠️ A LIVE read, not warmed for offline: who is connected exists only on the server. When the read
// fails the section says it needs a connection (keyed on the READ's state, not useOnlineStatus --
// resilience.md's register), never an "available" row for an app that may well be connected. The
// app rows wait for the read for the same reason. Disconnect is an online-only write (it ends a
// credential).
const APPS = [
  { kind: 'claude', name: 'Claude' },
  { kind: 'chatgpt', name: 'ChatGPT' },
  { kind: 'grok', name: 'Grok' },
];

// `bare`: on its own App settings page (Duet loop 5, N14), whose heading already names it.
export default function AiConnectionsSection({ bare = false }) {
  const { client, account } = useAuth();
  const enabled = Boolean(client?.aiConnections);
  const queryClient = useQueryClient();
  const { openConfirm } = useUI();
  const [openSetup, setOpenSetup] = useState(null);
  const { run } = useGatedMutation({
    offlineMessage: 'Disconnecting an AI app needs a connection.',
    errorMessage: "Couldn't disconnect that AI app. Try again.",
  });
  const query = useQuery({
    queryKey: queryKeys.aiConnections(),
    queryFn: listAiConnections,
    enabled,
    // Always revalidated on mount and on return to the tab: a connection is made in ANOTHER app
    // (Claude, ChatGPT, Grok), and the person comes straight back here to see it. Under the global 60s
    // staleTime the list (persisted, so even across a reload) kept saying "Not connected" for a
    // connection that had just been made.
    staleTime: 0,
  });

  if (!enabled) return null;

  const disconnect = (connection) =>
    openConfirm(
      `${connection.appName} will stop being able to read this household's training. You can connect it again any time.`,
      run(async () => {
        await disconnectAiConnection(connection.id);
        await queryClient.invalidateQueries({ queryKey: queryKeys.aiConnections() });
      }),
      { title: `Disconnect ${connection.appName}?`, confirmLabel: 'Disconnect' },
    );

  const included = planIncludes(account?.plan, 'AI_CONNECTIONS');
  const data = query.data;
  const otherOfYours = data ? data.yours.filter((c) => !APPS.some((a) => a.kind === c.appKind)) : [];

  return (
    <>
      {!bare && <SectionLabel>Connected AI apps</SectionLabel>}
      <Card size="dense" style={{ marginBottom: 24 }}>
        <p style={introStyle}>
          {/* Pro has AI_CONNECTIONS without AI_HOUSEHOLD_SHARING: a connection reads only your own
              training, so "you choose whose workouts" would be false there (Pro test pass, 2026-12-05). */}
          {planIncludes(account?.plan, 'AI_HOUSEHOLD_SHARING')
            ? 'Ask Claude, ChatGPT or Grok about your training. Only share what you allow: you choose whose workouts each app can read, and it can never change anything.'
            : 'Ask Claude, ChatGPT or Grok about your own training. Each app reads only your workouts, and it can never change anything.'}
        </p>
        {!included && (
          <div style={{ marginBottom: 12 }}>
            <PlusUpsell plan={account?.plan}>Asking an AI app about your training is part of Plus.</PlusUpsell>
          </div>
        )}
        {query.isPending && <Skeleton height={44} />}
        {!data && query.isError && <p style={mutedStyle}>Connected AI apps need a connection to show.</p>}
        {data && (
          <>
            {data.includingYou.map((c) => (
              <p key={`inc-${c.id}`} style={noticeStyle}>
                Your workouts are included in {c.connectedBy ? `${c.connectedBy}'s` : 'a household'} {c.appName}.
              </p>
            ))}
            {APPS.map((app) => {
              const mine = data.yours.filter((c) => c.appKind === app.kind);
              if (mine.length > 0) {
                return mine.map((c) => <ConnectionRow key={c.id} connection={c} onDisconnect={disconnect} />);
              }
              return (
                <AvailableRow
                  key={app.kind}
                  app={app}
                  canConnect={included}
                  open={openSetup === app.kind}
                  onToggle={() => setOpenSetup((current) => (current === app.kind ? null : app.kind))}
                />
              );
            })}
            {otherOfYours.map((c) => (
              <ConnectionRow key={c.id} connection={c} onDisconnect={disconnect} />
            ))}
            {data.household.length > 0 && (
              <>
                <div style={subheadStyle}>Other AI apps in this household</div>
                {data.household.map((c) => (
                  <ConnectionRow key={c.id} connection={c} onDisconnect={disconnect} showOwner />
                ))}
              </>
            )}
            {(data.yours.length > 0 || data.household.length > 0) && (
              <p style={mutedStyle}>
                This household today: {formatWhole(data.householdCallsToday)} of {formatWhole(data.dailyLimit)} AI
                requests.
              </p>
            )}
          </>
        )}
      </Card>
    </>
  );
}

// An app this login has not connected: its mark, "Not connected", and a "Set up" button that opens
// the steps for that app with the address to paste.
function AvailableRow({ app, canConnect, open, onToggle }) {
  const stepsId = `ai-setup-${app.kind}`;
  return (
    <>
      <div className="ai-app-row" data-testid="ai-available-app">
        <AiAppTile kind={app.kind} size={40} />
        <div className="ai-app-row__body">
          <div className="ai-app-row__name">{app.name}</div>
          <div className="ai-app-row__detail">{canConnect ? 'Not connected' : 'Included with Plus'}</div>
        </div>
        {canConnect && (
          <Button
            size="sm"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={stepsId}
            aria-label={`Set up ${app.name}`}
          >
            {/* "Set up", not "Connect": Playwright matches names as substrings, and "Connect Claude"
                is inside "Disconnect Claude Code (on this computer)". */}
            Set up
          </Button>
        )}
      </div>
      {open && <SetupSteps id={stepsId} app={app} />}
    </>
  );
}

// How to add Huddle in each app. Until Huddle is in their directories it is added by address
// (the handbook's "Connecting" says the same and points here). Grok has no directory: it is always
// added by address.
//
// ⚠️ The menu names and the plan/device lines are THEIR products, not ours, and they change: both
// were renamed once already (ChatGPT's "Apps & Connectors" is now Plugins; Claude's Connectors moved
// under Customize). Checked against Anthropic's and OpenAI's help pages on 2026-12-02, and Grok's
// against xAI's and X's MCP docs (docs.x.com/tools/mcp) on 2026-12-03; re-check them,
// and the handbook's matching "Connecting" lines, whenever either app moves the menu. Drop the
// plan/device lines once Huddle is in their directories.
function SetupSteps({ id, app }) {
  const { account } = useAuth();
  const sharing = planIncludes(account?.plan, 'AI_HOUSEHOLD_SHARING');
  const address = getApiUrl('/mcp');
  return (
    <div id={id} className="ai-setup">
      <ol>
        <FirstStep kind={app.kind} />
        <li>
          Name it <strong>Huddle</strong> and paste this address:
          <AddressField address={address} />
        </li>
        <li>
          Choose <strong>Connect</strong>, sign in to Huddle,{' '}
          {sharing ? <>and pick whose training {app.name} can read.</> : <>and allow it to read your training.</>}
        </li>
      </ol>
      <p className="ai-setup__note">{SETUP_NOTES[app.kind]}</p>
    </div>
  );
}

// Where each app keeps its connectors: the one step that differs between them.
function FirstStep({ kind }) {
  if (kind === 'claude') {
    return (
      <li>
        In Claude, open <strong>Customize</strong> &rarr; <strong>Connectors</strong>, choose <strong>+ Add</strong>,
        then <strong>Add custom connector</strong>.
      </li>
    );
  }
  if (kind === 'grok') {
    return (
      <li>
        On <strong>grok.com</strong> in a browser, open <strong>Connectors</strong>, choose{' '}
        <strong>New Connector</strong>, then <strong>Custom</strong>.
      </li>
    );
  }
  return (
    <li>
      On <strong>chatgpt.com</strong> in a browser, open <strong>Plugins</strong>, choose <strong>+</strong>, then{' '}
      <strong>Add custom MCP server</strong>.
    </li>
  );
}

const SETUP_NOTES = {
  claude:
    'Works on every Claude plan, including Free, which allows one custom connector. On a Claude Team or Enterprise plan, an owner adds it first.',
  chatgpt: "Add it in a browser: ChatGPT's phone app can't add one yet. Custom connectors need a paid ChatGPT plan.",
  grok: "Add it on grok.com in a browser; it then works in Grok's phone app too. Connectors are on every Grok plan; on Grok Business or Enterprise, a team admin adds it first.",
};

// The address with a Copy button. Typing a URL on a phone is the step people get wrong; copying is
// local, not a write, so it is the same in every condition. Without a clipboard (an old browser)
// the address is still selectable text.
function AddressField({ address }) {
  const { showToast } = useUI();
  const canCopy = typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      showToast('Address copied');
    } catch {
      showToast("Couldn't copy. Select the address instead.");
    }
  };
  return (
    <div className="ai-address">
      <code>{address}</code>
      {canCopy && (
        <Button size="sm" onClick={copy} aria-label="Copy address">
          <IconCopy size={14} />
          <span style={{ marginLeft: 6 }}>Copy</span>
        </Button>
      )}
    </div>
  );
}

function ConnectionRow({ connection, onDisconnect, showOwner = false }) {
  const people = connection.people.map((p) => p.name).join(', ') || 'nobody';
  const lastUsed = connection.lastUsedAt
    ? `Last used ${formatDateLabel(toLocalDateStr(connection.lastUsedAt))}`
    : 'Not used yet';
  return (
    <div className="ai-app-row" data-testid="ai-connection">
      <AiAppTile kind={connection.appKind} size={40} />
      <div className="ai-app-row__body">
        <div className="ai-app-row__name">
          <span>
            {connection.appName}
            {showOwner && connection.connectedBy ? (
              <span style={mutedInline}> · connected by {connection.connectedBy}</span>
            ) : null}
          </span>
          <span className="ai-status ai-status--on">Connected</span>
        </div>
        <div className="ai-app-row__detail">Reads: {people}</div>
        <div className="ai-app-row__detail">
          {lastUsed} · {formatWhole(connection.callsToday)} today · {formatWhole(connection.callsThisMonth)} this month
        </div>
      </div>
      <OfflineDisabledWrap message="Disconnecting needs a connection.">
        <Button size="sm" onClick={() => onDisconnect(connection)} aria-label={`Disconnect ${connection.appName}`}>
          Disconnect
        </Button>
      </OfflineDisabledWrap>
    </div>
  );
}

const introStyle = { fontSize: 14, color: 'var(--color-muted)', margin: '0 0 12px' };
const mutedStyle = { fontSize: 14, color: 'var(--color-muted)', margin: '12px 0 0' };
const noticeStyle = { fontSize: 14, margin: '0 0 12px' };
const subheadStyle = { fontSize: 13, fontWeight: 600, color: 'var(--color-muted)', margin: '16px 0 4px' };
const mutedInline = { fontWeight: 400, color: 'var(--color-muted)' };
