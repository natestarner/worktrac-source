import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createPastSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { historyScopeFor, refreshHistory } from '../../lib/queryClient';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useHistory } from '../../hooks/useHistory';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { deviceTimeZone, localDateTimeToIso, localDateTimeToMs, toLocalDateStr, toLocalTimeStr } from '../../utils/datetime';
import { workoutDayCounts } from '../../utils/exerciseFilter';
import WorkoutWhen, { TimeField } from '../log/WorkoutWhen';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import PlusUpsell from '../shared/PlusUpsell';
import { windowLabel } from '../shared/historyWindowCopy';

// `day`: the one day chosen in History, to open on.
export default function PastSessionModal({ day = null, onClose }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activePersonId, startEditingSession } = useAppState();
  const { people, account } = useAuth();
  const { online, run } = useGatedMutation();
  const compact = useMediaQuery('(max-width: 599px)');
  const { history } = useHistory(activePersonId, { fetch: false }); // History, under this sheet, fetches it
  const { historyWindow } = useHistoryWindow(activePersonId);
  const activePersonName = people.find((p) => p.id === activePersonId)?.name || '';

  const now = new Date().toISOString();
  const [date, setDate] = useState(() => {
    const today = toLocalDateStr(now);
    return day && day < today ? day : today;
  });
  const [time, setTime] = useState(toLocalTimeStr(now));

  // Warn, never block. The workout genuinely is saved and comes back on upgrade, so a `minDate` on the
  // calendar would turn a DISPLAY limit into a data-entry limit -- the app refusing to record
  // something that actually happened, which is the opposite of "nothing is deleted, ever".
  //
  // The boundary comes from the server's windowStart, never a client-side 90 days, so this warning
  // and the clamp it describes cannot disagree. An unknown window (Plus, or no answer yet) means no
  // warning: windowStart is non-null for every Free household, so absence here is never a Free
  // household being silently missed.
  //
  // Compared as epoch millis rather than as ISO strings: the two sides are formatted by different
  // writers (Date#toISOString always emits milliseconds, Jackson's Instant does not), so a
  // lexicographic comparison would disagree with the server at the exact boundary.
  const windowStart = historyWindow?.windowStart;
  const chosenAtMs = localDateTimeToMs(date, time);
  // The server's refusal, said before the workout is made (WorkoutSessionService#createPastSession): a
  // workout dated next week sat at the top of History as the latest one (Duet, 2026-12-25).
  const inFuture = chosenAtMs !== null && chosenAtMs > Date.now();
  const outsideWindow =
    Boolean(windowStart) && chosenAtMs !== null && chosenAtMs < new Date(windowStart).getTime();

  // Online-only (Tier 3): createPastSession has no idempotency key, so a queued offline replay would
  // duplicate the session -- gate it rather than let it queue. Retroactive entry is a sit-at-home
  // action anyway, never done mid-workout with no signal.
  const handleStart = run(async () => {
    const iso = localDateTimeToIso(date, time);
    const session = await createPastSession(activePersonId, iso, deviceTimeZone());
    // The new (empty) session belongs in this person's History immediately -- its month only.
    refreshHistory(queryClient, activePersonId,
      historyScopeFor(queryClient, activePersonId, session?.id, session?.startedAt ?? null));
    queryClient.invalidateQueries({ queryKey: queryKeys.historyWindow(activePersonId) });
    startEditingSession(session);
    onClose();
    navigate('/app/log');
  }, {
    offlineMessage: 'You need a connection to log a past workout.',
    showServerMessage: true,
    errorMessage: "Couldn't start that past workout.",
  });

  // initialFocus="dialog": nothing is asked for first, so nothing opens with a stray focus ring.
  return (
    <Modal
      title="Log a past workout"
      onClose={onClose}
      align={compact ? 'bottom' : 'center'}
      width={compact ? 420 : 360}
      initialFocus="dialog"
    >
      <p className="past-workout-ask">When did {activePersonName} work out?</p>
      <WorkoutWhen date={date} onDateChange={setDate} workoutCounts={workoutDayCounts(history)}>
        <TimeField
          label="Start"
          ariaLabel="Start time"
          value={time}
          onChange={setTime}
          describedBy={inFuture ? 'past-workout-problem' : undefined}
        />
      </WorkoutWhen>
      {outsideWindow && (
        <div style={{ marginTop: 'var(--space-3)' }}>
          <PlusUpsell plan={account?.plan}>
            That&rsquo;s outside {windowLabel(windowStart)}, which is what History, PRs and Trends
            show on Free. The workout still saves to your full history.
          </PlusUpsell>
        </div>
      )}
      <div className="when-foot">
        {inFuture && (
          <p id="past-workout-problem" className="when-problem" role="alert">
            A workout can&rsquo;t start in the future.
          </p>
        )}
        {!online && <p className="when-offline">Logging a past workout needs a connection.</p>}
        <Button
          variant="primary"
          fullWidth
          onClick={handleStart}
          disabled={!online || inFuture || chosenAtMs === null}
        >
          Start adding sets
        </Button>
      </div>
    </Modal>
  );
}
