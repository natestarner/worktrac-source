import { useEffect, useId, useState } from 'react';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useLivePeople } from '../../hooks/useLiveSession';
import { resolveExerciseId } from '../../lib/exerciseIdMap';
import { namesText } from '../../utils/groupRun';
import { OPEN_EXERCISE_MS, workingOutNow } from '../../utils/workingOutNow';
import ExerciseThumb from '../shared/ExerciseThumb';
import PersonCircle from '../shared/PersonCircle';
import SectionLabel from '../shared/SectionLabel';
import { usePlayPeople } from '../timed/playPeople';

const SHOWN = 2;

/**
 * "Working out now" on the Log page (Nate, 2026-12-29): what the others on this phone have open, so whoever it is
 * handed to starts on the same exercise in one tap. "Join in" opens their OWN screen for it; no numbers are copied.
 *
 * `joinable`: who is in a routine on their own phone that can be joined, by name (useJoinableGroups). They have a Join
 * of their own on this page, and what they had open here is not what they are doing (Nate, 2027-01-01).
 *
 * Shown only on the Log page of somebody with nothing open (LogTab): while they have an exercise open nothing here
 * can move under their thumb, whatever the others do.
 */
export default function WorkingOutNow({ personId, catalogById, logged, joinable = [], onJoin }) {
  const { people = [], account } = useAuth();
  const { openExercisesByPerson: open = {} } = useAppState();
  const timedPlay = useTimedPlay();
  const nameOf = usePlayPeople();
  const headingId = useId();
  const [all, setAll] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Not where people can't see each other (a Pro practice on Private): a client is never told who else trains.
  const others = account?.membersSeeEveryone === false ? [] : people.filter((p) => p.id !== personId && open[p.id] && !joinable.includes(p.name)).map((p) => p.id);
  const live = useLivePeople(others);
  const rows = workingOutNow({
    people: others,
    personId,
    open,
    isWorkingOut: (id) => live.has(id) && !timedPlay.includes(id),
    idOf: resolveExerciseId,
    logged,
    now,
  }).filter((row) => catalogById.has(row.exerciseId));

  // Somebody's hour running out while this page is open takes them off it.
  const nextOut = Math.min(...others.map((id) => open[id].leftScreenAt + OPEN_EXERCISE_MS).filter((at) => at > now));
  useEffect(() => {
    if (!Number.isFinite(nextOut)) return undefined;
    const id = setTimeout(() => setNow(Date.now()), Math.max(0, nextOut - Date.now()));
    return () => clearTimeout(id);
  }, [nextOut]);

  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className="working-out-now" aria-labelledby={headingId}>
      <SectionLabel id={headingId} style={{ marginBottom: 'var(--space-2)' }}>
        Working out now
      </SectionLabel>
      <div className="working-out-now__card">
        {shown.map(({ exerciseId, personIds }) => {
          const exercise = catalogById.get(exerciseId);
          const names = namesText(personIds.map((id) => nameOf(id).name));
          return (
            <button
              key={exerciseId}
              type="button"
              className="working-out-now__row pressable"
              aria-label={`Join in: ${exercise.name}, ${names}`}
              onClick={() => onJoin(exerciseId)}
            >
              <span className="working-out-now__picture">
                <ExerciseThumb exercise={exercise} />
                <span className="working-out-now__people">
                  {personIds.slice(0, 2).map((id) => (
                    <PersonCircle key={id} personId={id} size={22} />
                  ))}
                </span>
              </span>
              <span className="working-out-now__text">
                <span className="working-out-now__name">{exercise.name}</span>
                <span className="working-out-now__who">{names}</span>
              </span>
              <span className="soft-button working-out-now__join">Join in</span>
            </button>
          );
        })}
        {shown.length < rows.length && (
          <button type="button" className="working-out-now__all pressable" onClick={() => setAll(true)}>
            Show all {rows.length}
          </button>
        )}
      </div>
    </section>
  );
}
