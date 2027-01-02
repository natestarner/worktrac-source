import { useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { editSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { historyScopeFor, refreshHistory } from '../../lib/queryClient';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useHistory } from '../../hooks/useHistory';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useAuth } from '../../context/AuthContext';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { localDateTimeToIso, toLocalDateStr, toLocalTimeStr } from '../../utils/datetime';
import { workoutDayCounts } from '../../utils/exerciseFilter';
import { endFieldValue, endIsoFor, endProblem, endsNextDay, startProblem } from '../../utils/sessionTimes';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import PlusUpsell from '../shared/PlusUpsell';
import { windowLabel } from '../shared/historyWindowCopy';
import WorkoutWhen, { TimeField } from './WorkoutWhen';

// When a past workout was: its day, Start and End as rows (WorkoutWhen) and one Save, always in view
// (PastWorkoutHeader opens it).
//
// Date and Start MOVE the whole workout: its sets stay in it and its length is kept, so End is shown
// moving with them until someone sets it. End changes only when it finished -- the End tap that came
// late, or a past workout logged afterwards, which has no length until someone gives it one. A
// workout still going has no End field: it ends with End workout.
//
// Online-only, like logging a past workout (PastSessionModal). A change is one PATCH with absolute
// times, so it could be queued, but this is a sit-at-home screen and a time that saved nowhere
// while the header showed it would be the silently-lost outcome. A save that fails keeps the sheet and
// everything typed in it.
//
// A time the server would refuse (an end before the start, an end or start in the future) is said
// here before anything is sent, above Save. The server's own checks stay the authority; these
// mirror them (WorkoutSessionService#editSession, #checkedEnd). A field the browser reports as
// half-typed ("--:50 PM", `validity.badInput`) has the value '', which for End would otherwise save
// as "no length", so it is asked for instead.
//
// A workout still going is also the one on the session bar, so a moved start is written into the
// person's live session too (patched, never built: offline-internals.md).
export default function PastSessionTimes({ session, personId, onSaved, onClose }) {
  const queryClient = useQueryClient();
  const compact = useMediaQuery('(max-width: 599px)');
  const { history } = useHistory(personId);
  const { account } = useAuth();
  const { historyWindow } = useHistoryWindow(personId);
  const problemId = useId();
  const formRef = useRef(null);
  const [problem, setProblem] = useState(null);
  const { online, run } = useGatedMutation({
    offlineMessage: "Changing a workout's time needs a connection.",
    errorMessage: "Couldn't change that workout's time.",
    // The endpoint's refusals are written for a person ("A workout can't end in the future."). Said in
    // the sheet, which covers a toast.
    showServerMessage: true,
    onError: setProblem,
  });

  const savedDate = toLocalDateStr(session.startedAt);
  const savedTime = toLocalTimeStr(session.startedAt);
  const ongoing = session.endedAt == null;
  const [date, setDate] = useState(savedDate);
  const [start, setStart] = useState(savedTime);
  // null until someone sets it: End follows the start, keeping the workout's length.
  const [end, setEnd] = useState(null);

  // Unchanged, the start keeps the seconds the fields don't show.
  const moved = date !== savedDate || start !== savedTime;
  const startIso = !start ? null : moved ? localDateTimeToIso(date, start) : session.startedAt;
  const endIso =
    ongoing || startIso === null
      ? null
      : end === null
        ? new Date(Date.parse(session.endedAt) + Date.parse(startIso) - Date.parse(session.startedAt)).toISOString()
        : endIsoFor(startIso, end);
  const draft = { startedAt: startIso, endedAt: endIso };
  // Free shows the last months only, so a workout moved before them goes out of sight: said before it is saved, as
  // "Log a past workout" does (PastSessionModal, whose comment has why it compares numbers).
  const windowStart = historyWindow?.windowStart;
  const outsideWindow = moved && Boolean(windowStart) && startIso !== null && Date.parse(startIso) < Date.parse(windowStart);
  const shownEnd = end ?? endFieldValue(hasNoLength(session) ? { ...draft, endedAt: startIso } : draft);

  function change(set) {
    return (value) => {
      set(value);
      setProblem(null);
    };
  }

  const save = run(async () => {
    const halfTyped = [...(formRef.current?.querySelectorAll('input') ?? [])].some((el) => el.validity?.badInput);
    if (startIso === null || halfTyped) {
      setProblem(startIso === null ? 'Enter a start time.' : 'Finish typing the time.');
      return;
    }
    const wrong =
      end === null
        ? startProblem(session, startIso, Date.now())
        : (startProblem({ ...session, endedAt: null }, startIso, Date.now()) ??
          endProblem({ startedAt: startIso }, endIso, Date.now()));
    if (wrong) {
      setProblem(wrong);
      return;
    }
    const endMoved = end !== null && endIso !== session.endedAt;
    if (!moved && !endMoved) {
      onClose();
      return;
    }
    const updated = await editSession(session.id, {
      ...(moved && { startedAt: startIso }),
      ...(end !== null && { endedAt: endIso }),
    });
    onSaved(updated, personId);
    queryClient.invalidateQueries({ queryKey: queryKeys.historyWindow(personId) });
    if (updated && updated.endedAt == null) {
      queryClient.setQueryData(queryKeys.liveSession(personId), (live) =>
        live && live.id === updated.id ? { ...live, startedAt: updated.startedAt } : live);
    }
    // Both months: the one History holds the workout in now, and the one it is in after a move.
    refreshHistory(queryClient, personId, historyScopeFor(queryClient, personId, session.id, updated?.startedAt ?? null));
    onClose();
  });

  const nextDay = endIso !== null && endsNextDay(draft);

  return (
    <Modal
      title="Date and time"
      onClose={onClose}
      align={compact ? 'bottom' : 'center'}
      width={compact ? 420 : 360}
      initialFocus="dialog"
    >
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
        }}
      >
        <WorkoutWhen date={date} onDateChange={change(setDate)} workoutCounts={workoutDayCounts(history)}>
          <TimeField
            label="Start"
            ariaLabel="Start time"
            value={start}
            onChange={change(setStart)}
            describedBy={problem ? problemId : undefined}
          />
          {!ongoing && (
            <TimeField
              label="End"
              // An empty time field is a blank box on an iPhone, with no placeholder to explain it.
              note={shownEnd === '' ? 'not set' : nextDay ? 'next day' : null}
              ariaLabel="End time"
              value={shownEnd}
              onChange={change(setEnd)}
              describedBy={problem ? problemId : undefined}
            />
          )}
        </WorkoutWhen>
        {outsideWindow && (
          <div style={{ marginTop: 'var(--space-3)' }}>
            <PlusUpsell plan={account?.plan}>
              That&rsquo;s outside {windowLabel(windowStart)}, which is what History, PRs and Trends
              show on Free. The workout is kept, but you won&rsquo;t see it here.
            </PlusUpsell>
          </div>
        )}
        <div className="when-foot">
          {problem && (
            <p id={problemId} className="when-problem" role="alert">
              {problem}
            </p>
          )}
          {!online && <p className="when-offline">Changing a workout&rsquo;s time needs a connection.</p>}
          <Button type="submit" variant="primary" fullWidth onClick={save} disabled={!online}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function hasNoLength(session) {
  return session.endedAt === session.startedAt;
}
