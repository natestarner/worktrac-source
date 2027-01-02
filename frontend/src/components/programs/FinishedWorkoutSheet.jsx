import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useBeforeWindow } from '../../hooks/useHistoryWindow';
import { useDistanceStyles } from '../../hooks/useDistanceStyles';
import { useKeepPlace } from '../../hooks/useListScroll';
import { useRoutines } from '../../hooks/useRoutines';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { flattenHistory } from '../../lib/historySync';
import { toLocalDateStr } from '../../utils/datetime';
import { buildHistoryPrFlags, historyPrFlagKey } from '../../utils/historyPrFlags';
import { planOf } from '../../utils/programPlan';
import { timeOfSlot } from '../../utils/programResult';
import { slotName, slotText } from '../../utils/programWords';
import { routinesDone } from '../../utils/routineTrends';
import ExerciseThumb from '../shared/ExerciseThumb';
import Modal from '../shared/Modal';
import SetPillRow from '../shared/SetPillRow';
import MenuRow from './MenuRow';

// A workout of the program they finished: the sets done in it that day, read as History reads them. One marked as
// done, or not in the History this device holds yet, has only the rows below. `onUndo` is left out for whoever can't.
export default function FinishedWorkoutSheet({ personId, program, slot, day, exerciseById, onSee, onUndo, onClose }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const keepPlace = useKeepPlace();
  const distanceStyles = useDistanceStyles();
  const { history, live, status } = useStatsFromHistory(personId);
  const { everyRoutine } = useRoutines(personId);
  const time = useMemo(
    () => (status === 'ready' ? timeOfSlot(planOf(program), routinesDone(history, { live, routines: everyRoutine }), slot) : null),
    [status, program, history, live, everyRoutine, slot],
  );
  const shownOnFree = useBeforeWindow(personId, slot.entry.happenedAt);
  const sessions = useMemo(() => flattenHistory(history), [history]);
  const { setMarks } = useMemo(() => buildHistoryPrFlags(sessions), [sessions]);
  const session = time?.sessionId == null ? null : sessions.find((s) => s.id === time.sessionId);

  // A set's own records, found by its place in the workout: `time` holds only the ones done in this routine.
  function marksOf(entry) {
    const whole = session?.entries.find((e) => e.exerciseId === entry.exerciseId);
    const marks = setMarks.get(historyPrFlagKey(time.sessionId, entry.exerciseId));
    return whole && marks ? entry.sets.map((set) => marks[whole.sets.indexOf(set)] ?? []) : undefined;
  }

  // That day in History, the way a day tapped on Trends opens it.
  function openHistory() {
    const date = toLocalDateStr(session.startedAt);
    keepPlace();
    navigate('/app/history', { state: { historyDates: { from: date, to: date, backTo: program.name, backPath: pathname } } });
  }

  const pick = (action) => () => {
    onClose();
    action(slot);
  };

  return (
    <Modal title={slotName(slot)} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      <p className="program-sheet-sub">{slotText(slot)} &middot; {day}</p>
      {/* "Anything", since one only marked as done has nothing behind it, and nothing here can tell which it was. */}
      {status === 'ready' && !time && shownOnFree && (
        <p className="program-sheet-sub" style={{ marginTop: 0 }}>Free shows {shownOnFree}. Anything you logged then is saved.</p>
      )}
      {time && (
        <ul className="program-done-sets">
          {time.entries.map((entry) => (
            <li key={entry.exerciseId} className="history-entry">
              <div className="session-exercise-head">
                <ExerciseThumb exercise={exerciseById.get(entry.exerciseId) ?? { id: entry.exerciseId }} />
                <span className="history-entry-name">{entry.exerciseName}</span>
              </div>
              <SetPillRow sets={entry.sets} prMarks={marksOf(entry)} distanceStyle={distanceStyles.get(entry.exerciseId)} />
            </li>
          ))}
        </ul>
      )}
      <div className="routine-menu program-sheet-rows" role="group" aria-label={`Options for ${slotName(slot)}`}>
        {session && <MenuRow label="Open in History" onClick={openHistory} />}
        {onSee && <MenuRow label="See the routine" onClick={pick(onSee)} />}
        {onUndo && <MenuRow label="Not done after all" hint="Anything you logged stays in History." onClick={pick(onUndo)} />}
      </div>
    </Modal>
  );
}
