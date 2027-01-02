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
import { editedWorkoutDay, formatDayHeading, formatTime, formatTimeRange, toLocalDateStr } from '../../utils/datetime';
import { endsNextDay } from '../../utils/sessionTimes';
import Card from '../shared/Card';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconCalendar, IconChevronRight, IconPencil } from '../shared/icons';
import PastSessionTimes from './PastSessionTimes';

// The top of the page while a past workout is being added or edited: a dark bar with which one it is and Done, and
// under it a card with when it was and Delete workout. Everything below is the ordinary Log screen, writing to that day.
//
// Its own page, with a dark header (Nate, 2026-12-30): with the names and the tabs up it looked like logging a new
// workout, and a tap on either closed it without a word. So AppShell hides them, as on the app's other full pages, and
// the bar stays at the top while the page scrolls. It says "Editing" and always the date, even for today and yesterday:
// "Editing today" read as today's own workout. The button that logs a set says the day too (ExerciseDetail).
//
// `slim`: an exercise is open below. Only the bar stays, so that exercise's Log set is on a phone's screen.
// `liveStartedAt`: this person's own workout that is still going meanwhile.
export default function PastWorkoutHeader({ session, personId, personName, slim, liveStartedAt = null, onSaved, onDone }) {
  const [editingTimes, setEditingTimes] = useState(false);
  const ongoing = session.endedAt == null;
  const whose = personName ? `${personName}\u2019s ` : '';
  const what = `${whose}${ongoing ? 'workout in progress' : 'past workout'}`;

  return (
    <>
      <div className="editing-bar">
        <span className="editing-bar-icon" aria-hidden="true">
          <IconPencil size={21} />
        </span>
        <div className="editing-bar-text">
          <h2 id="past-workout-title" className="editing-bar-title">
            Editing {editedWorkoutDay(session.startedAt)}
          </h2>
          <p className="editing-bar-whose">{what[0].toUpperCase() + what.slice(1)}</p>
        </div>
        <button type="button" className="editing-bar-done pressable" onClick={onDone}>
          Done
        </button>
      </div>
      {!slim && (
        <Card size="dense" className="past-workout">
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
          {liveStartedAt && (
            <p className="past-workout-live">
              {whose || 'Your '}
              {formatTime(liveStartedAt)} workout is still going
            </p>
          )}
        </Card>
      )}
      {editingTimes && (
        <PastSessionTimes
          session={session}
          personId={personId}
          onSaved={onSaved}
          onClose={() => setEditingTimes(false)}
        />
      )}
    </>
  );
}

// "Thursday, Dec 24", but "today" and "yesterday" inside a sentence.
function dayWithinSentence(iso) {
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
    showToast('Workout deleted');
  });

  return (
    <OfflineDisabledWrap message="Deleting a workout needs a connection.">
      <button
        type="button"
        className="past-workout-delete pressable"
        onClick={() => {
          // The program's tick is its own and stays; it can be taken off there.
          const inProgram = flattenHistory(queryClient.getQueryData(queryKeys.history(personId)))
            .find((s) => s.id === session.id)?.runs?.some((r) => r.program);
          openConfirm(
            `Everything logged ${onDay(session.startedAt)} at ${formatTime(session.startedAt)} will be deleted, and your PRs and Trends updated.${inProgram ? ' Your program still counts it as done.' : ''} This can't be undone.`,
            remove,
            { title: 'Delete this workout?', confirmLabel: 'Delete' },
          );
        }}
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
