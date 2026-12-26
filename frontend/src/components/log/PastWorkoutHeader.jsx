import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { deleteSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { flattenHistory } from '../../lib/historySync';
import { hasUnsyncedWrites, invalidateAfterImport } from '../../lib/queryClient';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { formatDayHeading, formatTime, formatTimeRange, toLocalDateStr } from '../../utils/datetime';
import { endsNextDay } from '../../utils/sessionTimes';
import Button from '../shared/Button';
import Card from '../shared/Card';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconCalendar, IconChevronRight } from '../shared/icons';
import PastSessionTimes from './PastSessionTimes';

// The card at the top of Log while a past workout is being added or edited: which day it is, when it
// was, Done, and Delete workout. Everything below it is the ordinary Log screen, writing to that day.
//
// It replaced a black frame around the whole screen (Duet's design review, H1, 2026-12-25). The day
// is what tells this from today's workout now: large here, and again under Log set
// (ExerciseDetail's `goesInto`), where the header has usually scrolled away. Always the date, even
// for today and yesterday: "Editing today" read as today's own workout.
//
// `slim`: an exercise is open below. Only the day and Done stay, on one line, so that exercise's Log
// set is on a phone's screen without scrolling; and Done is quiet, since Log set is the orange button.
export default function PastWorkoutHeader({ session, personId, slim, onSaved, onDone }) {
  const [editingTimes, setEditingTimes] = useState(false);
  const ongoing = session.endedAt == null;

  return (
    <Card size="dense" className={`past-workout${slim ? ' past-workout--slim' : ''}`}>
      <div className="past-workout-top">
        <div>
          {!slim && <p className="past-workout-eyebrow">{ongoing ? 'Workout in progress' : 'Past workout'}</p>}
          <h2 id="past-workout-title" className="past-workout-title">
            {formatDayHeading(toLocalDateStr(session.startedAt), { relative: false })}
          </h2>
        </div>
        <Button variant={slim ? 'secondary' : 'primary'} size={slim ? 'sm' : undefined} onClick={onDone}>
          Done
        </Button>
      </div>
      {!slim && (
        <div className="past-workout-actions">
          <OfflineDisabledWrap message="Changing a workout's time needs a connection.">
            <button
              type="button"
              className="past-workout-when pressable"
              aria-label={`Change date and time: ${whenLabel(session)}`}
              onClick={() => setEditingTimes(true)}
            >
              <IconCalendar size={18} aria-hidden="true" />
              <span>{whenLabel(session)}</span>
              <IconChevronRight size={16} aria-hidden="true" />
            </button>
          </OfflineDisabledWrap>
          {/* A workout still going is ended from the session bar first; the server refuses it too. */}
          {!ongoing && <DeleteWorkoutButton session={session} personId={personId} />}
        </div>
      )}
      {editingTimes && (
        <PastSessionTimes
          session={session}
          personId={personId}
          onSaved={onSaved}
          onClose={() => setEditingTimes(false)}
        />
      )}
    </Card>
  );
}

// "Thursday, Dec 24", but "today" and "yesterday" inside a sentence.
export function dayWithinSentence(iso) {
  const day = formatDayHeading(toLocalDateStr(iso));
  return day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day;
}

function whenLabel(session) {
  if (session.endedAt == null) return `Started ${formatTime(session.startedAt)}`;
  if (session.endedAt === session.startedAt) return `${formatTime(session.startedAt)} · no end time`;
  const range = formatTimeRange(session.startedAt, session.endedAt);
  return endsNextDay(session) ? `${range}, next day` : range;
}

// Online-only like the rest of this screen's own writes, and the server's row is the last thing to
// go, so nothing is removed here until it has answered.
function DeleteWorkoutButton({ session, personId }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { openConfirm, showToast } = useUI();
  const { doneEditingSession, clearVolumePrCelebrated } = useAppState();
  const { run } = useGatedMutation({
    offlineMessage: 'Deleting a workout needs a connection.',
    errorMessage: "Couldn't delete that workout. Try again.",
    showServerMessage: true,
  });

  const remove = run(async () => {
    // A set still queued for this workout would arrive after it was gone and be refused for good.
    if (hasUnsyncedWrites(queryClient, personId)) {
      showToast('Some changes are still saving. Try again in a moment.', { tone: 'info' });
      return;
    }
    const entries = flattenHistory(queryClient.getQueryData(queryKeys.history(personId)))
      .find((s) => s.id === session.id)?.entries ?? [];
    try {
      await deleteSession(session.id);
    } catch (error) {
      if (error?.status !== 404) throw error; // already gone: that is what was asked for
    }
    // The records it held are gone, so beating the ones left is news again.
    entries.forEach((entry) => clearVolumePrCelebrated(entry.exerciseId));
    refreshRoutineLists(queryClient);
    queryClient.invalidateQueries({ queryKey: queryKeys.routineReportsFor(personId) });
    // Waited for, so History doesn't open on the workout just deleted.
    await invalidateAfterImport(queryClient, personId);
    doneEditingSession();
    navigate('/app/history');
    showToast('Workout deleted.');
  });

  return (
    <OfflineDisabledWrap message="Deleting a workout needs a connection.">
      <button
        type="button"
        className="past-workout-delete pressable"
        onClick={() =>
          openConfirm(
            `Everything logged ${onDay(session.startedAt)} at ${formatTime(session.startedAt)} will be deleted, and your PRs and Trends updated. This can't be undone.`,
            remove,
            { title: 'Delete this workout?', confirmLabel: 'Delete' },
          )
        }
      >
        Delete workout
      </button>
    </OfflineDisabledWrap>
  );
}

function onDay(iso) {
  const day = dayWithinSentence(iso);
  return day === 'today' || day === 'yesterday' ? day : `on ${day}`;
}
