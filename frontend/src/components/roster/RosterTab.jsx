import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { queryKeys } from '../../api/queryKeys';
import { listRoster } from '../../api/roster';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import Card from '../shared/Card';
import Skeleton from '../shared/Skeleton';
import EmptyState from '../shared/EmptyState';
import BackLink from '../shared/BackLink';
import PageTitle from '../shared/PageTitle';
import PersonCircle from '../shared/PersonCircle';
import IconButton from '../shared/IconButton';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconBell, IconBellOff, IconCheck } from '../shared/icons';
import { planIncludes } from '../../utils/planFeatures';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import RemindClientModal from './RemindClientModal';
import { useGoBack } from '../../hooks/useGoBack';
import { useAppState } from '../../context/AppStateContext';

/**
 * The roster — everyone on the account, quietest first.
 *
 * A family has a person switcher and needs nothing more. A trainer with forty clients has one
 * recurring question, and it is always the same one: who has stopped showing up? The server does
 * the ordering (RosterService) so the answer is at the top rather than found by scrolling.
 *
 * ⚠️ THE SORT IS THE SERVER'S, AND MUST STAY THERE. Re-sorting here would mean two orderings of the
 * same list, and the client's would be computed against the device's own clock -- which on a phone
 * with a wrong date reorders the one screen whose entire purpose is the order.
 */
export default function RosterTab() {
  const goBack = useGoBack();
  const { account, people } = useAuth();
  const { selectPerson } = useAppState();
  const vocab = accountVocab(account?.vocab);
  const { selfPersonId } = useAccountAccess();
  const [reminding, setReminding] = useState(null); // the roster entry being reminded, or null
  const queryClient = useQueryClient();
  const canRemind = planIncludes(account?.plan, 'CLIENT_REMINDERS');

  const { data: roster, isLoading, isError } = useQuery({
    queryKey: queryKeys.roster(undefined),
    queryFn: () => listRoster(),
  });

  // ⚠️ THE OWNER IS NOT ONE OF THEIR OWN CLIENTS. RosterService reads through PersonService.list,
  // which returns every person the caller can see -- including the trainer's own training profile,
  // since visibility (not "is this a client") is the question it answers. Filtering here, rather
  // than asking the server to exclude the owner, keeps this the same "no plan gate, filter is
  // presentation" shape the rest of this screen already has.
  //
  // Matched by the PRIMARY person, not by the viewer's own identity: useAccountAccess().selfPersonId
  // is null for an OWNER by design (frontend-core.md), and a manager (assistant) viewing this same
  // list must not see the trainer counted as their own client either. `people` is undefined on an
  // older auth snapshot or a still-booting render, and no `people` means no owner to identify --
  // fails open to showing everyone, same direction as every other unknown-state default in this app.
  const ownerPersonId = people?.find((p) => p.isPrimary)?.id;
  const clients = roster?.filter((entry) => String(entry.personId) !== String(ownerPersonId));

  return (
    <div>
      <BackLink onClick={goBack}>&larr; Back</BackLink>

      <PageTitle>{capitalize(vocab.member)}s</PageTitle>

      {isLoading && (
        <Card size="dense" style={{ marginBottom: 24 }}>
          <Skeleton height={18} style={{ marginBottom: 12 }} />
          <Skeleton height={18} style={{ marginBottom: 12 }} />
          <Skeleton height={18} />
        </Card>
      )}

      {/* A read with nothing cached behind it. Saying so beats a spinner over a request that will
          not succeed, and beats an empty roster, which would read as "nobody is here". */}
      {isError && !roster && (
        <Card size="dense" style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 14, color: 'var(--color-muted)' }}>
            Couldn&rsquo;t load your {vocab.member}s just now. This screen works offline once
            it&rsquo;s loaded at least once.
          </div>
        </Card>
      )}

      {clients && clients.length === 0 && (
        <EmptyState title={`No ${vocab.member}s yet`} body={`Add one with + Add person in the bar across the top, then invite them to their own login from Profile.`} />
      )}

      {clients && clients.length > 0 && (
        <Card flush style={{ marginBottom: 24 }}>
          {clients.map((entry, index) => (
            <RosterRow
              key={entry.personId}
              entry={entry}
              vocab={vocab}
              last={index === clients.length - 1}
              onOpen={() => selectPerson(entry.personId)}
              // Only someone with their own login can be told anything, and an assistant on this list
              // is not reminded by themselves.
              onRemind={canRemind && entry.hasLogin && String(entry.personId) !== String(selfPersonId)
                ? () => setReminding(entry)
                : null}
            />
          ))}
        </Card>
      )}

      {reminding && (
        <RemindClientModal
          client={reminding}
          onClose={() => setReminding(null)}
          onSent={(personId) => {
            // Shown at once, then confirmed: the refetch must not be what the check mark waits for.
            queryClient.setQueryData(queryKeys.roster(undefined), (rows) => rows?.map((row) => (
              row.personId === personId ? { ...row, daysSinceReminded: 0 } : row)));
            queryClient.invalidateQueries({ queryKey: queryKeys.roster(undefined) });
          }}
        />
      )}
    </div>
  );
}

// A tap opens that client: it selects them, and AppShell's person switch takes the trainer to that
// client's last screen, exactly as the person bar does. Rows were not tappable until the 2026-12-05
// Pro test pass. The bell is beside that button, not inside it: one button can't hold another.
function RosterRow({ entry, vocab, last, onOpen, onRemind }) {
  return (
    <div className="roster-row" style={{ borderBottom: last ? 'none' : undefined }}>
      <button
        type="button"
        className="pressable"
        onClick={onOpen}
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: 'left',
          background: 'none',
          border: 'none',
          color: 'inherit',
          font: 'inherit',
          cursor: 'pointer',
          minHeight: 44,
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          padding: 'var(--space-3)',
        }}
      >
        <PersonCircle personId={entry.personId} size={36} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--text-md)', fontWeight: 'var(--weight-semibold)' }}>
            {entry.personName}
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>
            {describeActivity(entry, vocab)}
          </div>
          {/* In words too: the crossed-out bell said nothing when tapped (Duet, 2026-12-25). */}
          {onRemind && entry.remindersOff && (
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>Turned off reminders</div>
          )}
          {onRemind && !entry.remindersOff && entry.daysSinceReminded != null && (
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>
              {describeReminder(entry.daysSinceReminded)}
            </div>
          )}
        </div>
        {/* The number a trainer scans down the column for. Rendered as its own element rather than
            folded into the sentence above so the eye can run down it, on two lines so whole words fit
            beside a long name on a phone. */}
        <div className="roster-row-count">
          {entry.sessionsInWindow === 1 ? '1 workout' : `${entry.sessionsInWindow} workouts`}
          {' '}
          <span>in 4 weeks</span>
        </div>
      </button>
      <div className="roster-row-action">
        {onRemind && (entry.remindersOff ? (
          <span className="roster-reminders-off" role="img" aria-label={`${entry.personName} has turned off reminders`}>
            <IconBellOff size={18} />
          </span>
        ) : entry.daysSinceReminded === 0 ? (
          <span className="roster-reminded" role="img" aria-label={`${entry.personName} was reminded today`}>
            <IconCheck size={18} />
          </span>
        ) : (
          <OfflineDisabledWrap message="Sending a reminder needs a connection.">
            <IconButton icon={IconBell} label={`Remind ${entry.personName}`} onClick={onRemind} />
          </OfflineDisabledWrap>
        ))}
      </div>
    </div>
  );
}

function describeReminder(days) {
  if (days === 0) return 'Reminded today';
  return days === 1 ? 'Reminded yesterday' : `Reminded ${days} days ago`;
}

/**
 * The row's own sentence.
 *
 * ⚠️ "Never" is its own case, not "a very long time ago". `daysSinceLastWorkout` is null for
 * somebody who has never logged anything precisely so this cannot render a number for them --
 * the server deliberately sends no sentinel for the same reason.
 */
function describeActivity(entry, vocab) {
  if (entry.daysSinceLastWorkout == null) {
    return entry.hasLogin
      ? 'Has never logged a workout'
      : `No workouts yet. This ${vocab.member} has no login`;
  }

  const when = entry.daysSinceLastWorkout === 0
    ? 'Trained today'
    : entry.daysSinceLastWorkout === 1
      ? 'Trained yesterday'
      : `Last trained ${entry.daysSinceLastWorkout} days ago`;

  if (entry.currentStreakWeeks > 0) {
    const weeks = entry.currentStreakWeeks === 1 ? 'week' : 'weeks';
    return `${when} · ${entry.currentStreakWeeks} ${weeks} running`;
  }
  return when;
}
