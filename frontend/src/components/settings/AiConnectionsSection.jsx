import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { queryKeys } from '../../api/queryKeys';
import { disconnectAiConnection, listAiConnections } from '../../api/aiConnect';
import { getApiUrl } from '../../config';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import { formatWhole } from '../../utils/formatSet';
import SectionLabel from '../shared/SectionLabel';
import Card from '../shared/Card';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import Skeleton from '../shared/Skeleton';

// "Connected AI apps": Claude and ChatGPT connections to this household (docs/architecture/ai-connector.md).
//
// Three lists, so nobody is shared behind their back:
//   - yours: the connections this login made, with whose training each reads;
//   - in this household: everyone else's, shown to the OWNER only (a child's own included);
//   - "Your workouts are included in …": other logins' connections that include this person.
//
// Rendered only while the connector is on (/me's client.aiConnections), so switching the feature off
// hides it without a release.
//
// ⚠️ A LIVE read, not warmed for offline: who is connected exists only on the server. When the read
// fails the section says it needs a connection (keyed on the READ's state, not useOnlineStatus --
// resilience.md's register), never an empty "No AI apps connected", which would be a lie about a
// household that has some. Disconnect is an online-only write (it ends a credential).
export default function AiConnectionsSection() {
  const { client } = useAuth();
  const enabled = Boolean(client?.aiConnections);
  const queryClient = useQueryClient();
  const { openConfirm } = useUI();
  const { run } = useGatedMutation({
    offlineMessage: 'Disconnecting an AI app needs a connection.',
    errorMessage: "Couldn't disconnect that AI app. Try again.",
  });
  const query = useQuery({
    queryKey: queryKeys.aiConnections(),
    queryFn: listAiConnections,
    enabled,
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

  const data = query.data;
  return (
    <>
      <SectionLabel>Connected AI apps</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <p style={introStyle}>
          Ask Claude or ChatGPT about your training. Only share what you allow: you choose whose workouts each app
          can read, and it can never change anything.
        </p>
        {/* Always shown, not only while nothing is connected: the handbook points here for it, and
            a second app (ChatGPT beside Claude) needs it as much as the first. */}
        <p style={{ ...mutedStyle, marginTop: 0, marginBottom: 12 }}>
          To connect, add a custom connector in Claude or ChatGPT with this address:{' '}
          <code style={codeStyle}>{getApiUrl('/mcp')}</code>
        </p>
        {query.isPending && <Skeleton height={44} />}
        {!data && query.isError && (
          <p style={mutedStyle}>Connected AI apps need a connection to show.</p>
        )}
        {data && (
          <>
            {data.includingYou.map((c) => (
              <p key={`inc-${c.id}`} style={noticeStyle}>
                Your workouts are included in {c.connectedBy ? `${c.connectedBy}'s` : 'a household'} {c.appName}.
              </p>
            ))}
            {data.yours.length === 0 && data.household.length === 0 && (
              <p style={mutedStyle}>No AI apps connected yet.</p>
            )}
            {data.yours.map((c) => (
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

function ConnectionRow({ connection, onDisconnect, showOwner = false }) {
  const people = connection.people.map((p) => p.name).join(', ') || 'nobody';
  const lastUsed = connection.lastUsedAt
    ? `Last used ${formatDateLabel(toLocalDateStr(connection.lastUsedAt))}`
    : 'Not used yet';
  return (
    <div style={rowStyle} data-testid="ai-connection">
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>
          {connection.appName}
          {showOwner && connection.connectedBy ? <span style={mutedInline}> · connected by {connection.connectedBy}</span> : null}
        </div>
        <div style={detailStyle}>Reads: {people}</div>
        <div style={detailStyle}>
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
const codeStyle = { fontSize: 13, wordBreak: 'break-all' };
const mutedInline = { fontWeight: 400, color: 'var(--color-muted)' };
const detailStyle = { fontSize: 13, color: 'var(--color-muted)', marginTop: 2 };
const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '12px 0',
  borderTop: '1px solid var(--color-border)',
};
