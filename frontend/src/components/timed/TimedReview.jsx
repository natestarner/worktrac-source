import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { dispatchDurableWrite, LOG_SET_MUTATION_KEY } from '../../lib/queryClient';
import { isSessionEnded } from '../../lib/endedSessions';
import { endWorkoutNow, liveWorkoutHasSets } from '../../lib/endWorkout';
import { flattenHistory } from '../../lib/historySync';
import { queryKeys } from '../../api/queryKeys';
import { editRow, needsReps, reviewRows, reviewWrites, rowSet, savedSummary } from '../../utils/timedReview';
import { formatSetSpaced } from '../../utils/formatSet';
import { formatRestTime } from '../../utils/datetime';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import { LOG_PATH } from '../log/searchRoute';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import ExerciseThumb from '../shared/ExerciseThumb';
import { IconChevronLeft, IconChevronRight, IconMinimize } from '../shared/icons';

// The review of a timed routine (phase 5): each person's steps, ready to save as sets. The rows and
// what they save are utils/timedReview.js; this draws them and saves.
//
// Saving is the ordinary durable log path (LOG_SET, one write per ticked step, each at the time its
// step ended), so it is the same in every connectivity mode: nothing here asks the network. The run
// stays on the device (TimedPlayContext persists it, edits included) until it is saved or discarded.
//
// Several people: "Log everything" saves everyone's list as it stands; "Edit by person" pages through
// them (swipe, or the arrows) to change weight, reps and which steps count. Someone on their own sees
// their list, editable, and one Save.
//
// A rep step nobody has reps for (no target, never logged before) says "Add reps", and Save / Log
// everything goes to the first such field instead of saving: the app never makes reps up, and 0 would
// record a failed set (utils/timedReview.js#needsReps). Unticking the step is the other way past it.

const SWIPE_PX = 50;

function usePeopleNames() {
  const { people } = useAuth();
  return useMemo(() => {
    const names = {};
    for (const p of people ?? []) names[String(p.id)] = p.name;
    return names;
  }, [people]);
}

// The run belongs to this person's workout in progress when that workout is open and began no later
// than the run did. Otherwise (ended since, or a newer workout begun) the review's sets go to the
// run's own workout on the server, and History is where they show.
function runInLiveWorkout(queryClient, person) {
  const live = queryClient.getQueryData(queryKeys.liveSession(person.personId));
  if (!live || isSessionEnded(person.personId, live.id) || live.endedAt != null) return false;
  if (!live.startedAt || !person.startedAt) return true;
  return Date.parse(live.startedAt) <= Date.parse(person.startedAt) + 1000;
}

function rowText(row) {
  if (row.saved && row.skipped) return '';
  // One word for any step that will not be saved, done or not (Duet run, Dec 8: an unticked timed
  // row showed its time while an unticked rep row said Skipped).
  if (!row.ticked) return 'Skipped';
  if (needsReps(row)) return 'Add reps';
  const set = rowSet({ ...row, ticked: true, saved: false });
  return set ? formatSetSpaced(set) : 'Skipped';
}

export default function TimedReview() {
  const play = useTimedPlay();
  const { run } = play;
  const names = usePeopleNames();
  const goBack = useGoBack();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { account } = useAuth();
  const { endRoutineFor, activePersonId, setRestTimer } = useAppState();
  const { openConfirm, setEndSheet, showToast, clearRestTimer } = useUI();
  const { exercises } = useExercises();
  const [editing, setEditing] = useState(null); // index into run.people while paging, else null
  // Set by a Save that found reps missing: the fields say so from then on, and the first one takes
  // the focus once it is on screen (after the pager opens, for a family).
  const [askedForReps, setAskedForReps] = useState(false);
  const [focusId, setFocusId] = useState(null);

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId, editing]);

  const defaultUnit = account?.defaultUnit || 'lb';
  const byId = useMemo(() => {
    const map = new Map();
    for (const e of exercises) map.set(String(e.id), e);
    return map;
  }, [exercises]);

  const rowsByPerson = useMemo(() => {
    const out = {};
    for (const p of run.people) {
      const history = flattenHistory(queryClient.getQueryData(queryKeys.history(p.personId)));
      out[p.personId] = reviewRows(run, p.personId, {
        exerciseOf: (id) => byId.get(String(id)) ?? null,
        history,
        defaultUnit,
      });
    }
    return out;
  }, [run, byId, defaultUnit, queryClient]);

  const alone = run.people.length === 1;
  const nameOf = (personId) => names[String(personId)] ?? 'Someone';

  function change(personId, index, patch) {
    play.replace((current) => current && editRow(current, personId, index, patch));
  }

  function discard() {
    openConfirm('Nothing from this routine will be saved.', () => {
      for (const p of run.people) {
        endRoutineFor(p.personId, p.runKey);
        // The workout this routine opened goes with it while nothing is in it (Duet run, Dec 8:
        // everyone was left with "Session in progress · Nothing logged"). One that was already
        // under way, or holds a set logged by hand, is left running.
        if (p.freshWorkout && !liveWorkoutHasSets(p.personId, queryClient)) {
          endWorkoutNow(
            p.personId,
            { clearRestTimer, clearAppRestTimer: () => setRestTimer({ personId: p.personId }) },
            queryClient,
          );
        }
      }
      play.clear();
    }, { title: 'Discard this routine?', confirmLabel: 'Discard', destructive: true });
  }

  // Every row still waiting for reps, in the order the review shows them.
  const missingReps = run.people.flatMap((p) =>
    rowsByPerson[p.personId].filter(needsReps).map((row) => ({ personId: p.personId, row })),
  );

  function askForReps() {
    const first = missingReps[0];
    setAskedForReps(true);
    if (!alone) setEditing(run.people.findIndex((p) => String(p.personId) === String(first.personId)));
    setFocusId(repsFieldId(first.personId, first.row.index));
  }

  function save() {
    if (missingReps.length > 0) {
      askForReps();
      return;
    }
    let you = null;
    // Everyone else whose workout this run is part of: the end sheet's "End routine & everyone's
    // workout" ends theirs with yours (Nate, Dec 7). Someone whose workout ended since, or who began
    // a newer one, is left alone -- their review's sets go to History either way.
    const alsoEnds = [];
    for (const person of run.people) {
      const rows = rowsByPerson[person.personId];
      for (const vars of reviewWrites(run, person.personId, rows)) {
        dispatchDurableWrite(queryClient, LOG_SET_MUTATION_KEY, vars);
      }
      const isYou = String(person.personId) === String(activePersonId);
      const live = runInLiveWorkout(queryClient, person);
      if (isYou && live) {
        you = { person, rows };
      } else {
        if (live) alsoEnds.push(person.personId);
        endRoutineFor(person.personId, person.runKey);
      }
    }
    play.clear();
    navigate(LOG_PATH);
    if (you) {
      // Routine complete: the routine's end question (Phase 1's finish), counted on what was saved.
      const { done, total, skipped } = savedSummary(you.rows);
      setEndSheet({
        personId: you.person.personId,
        alsoEnds,
        ended: false,
        routine: {
          name: run.routineName ?? 'Routine',
          status: `${done} of ${total} done${skipped > 0 ? ` · ${skipped} skipped` : ''}`,
          doneCount: done,
          total,
          hadSets: done > 0,
        },
      });
    } else {
      showToast('Routine saved to History.');
    }
  }

  if (editing != null && !alone) {
    const index = Math.min(editing, run.people.length - 1);
    return (
      <PersonPager
        run={run}
        index={index}
        nameOf={nameOf}
        rowsByPerson={rowsByPerson}
        byId={byId}
        onChange={change}
        onMove={(next) => setEditing(Math.max(0, Math.min(run.people.length - 1, next)))}
        onDone={() => setEditing(null)}
        askedForReps={askedForReps}
      />
    );
  }

  const doneCount = (rows) => rows.filter((r) => r.saved || r.ticked).length;

  return (
    <section className="player player--review" aria-label="Routine review">
      <header className="player-top">
        <div className="player-top-side" />
        <div className="player-heading">
          <span className="player-routine-name">{run.routineName ?? 'Routine'} complete</span>
          <span className="player-step-count">Review and save</span>
        </div>
        <div className="player-top-side player-top-side--end">
          <IconButton icon={IconMinimize} label="Minimize player" onClick={goBack} size={20} />
        </div>
      </header>

      <div className="review-body">
        <p className="review-intro">
          {alone
            ? 'Check what you did, then save it to your workout.'
            : 'Each person\u2019s steps, as they did them. Log everything, or edit someone first.'}
        </p>
        {run.people.map((person) => {
          const rows = rowsByPerson[person.personId];
          return (
            <div key={person.personId} className="review-card">
              <div className="review-card-head">
                <h2>{alone ? 'Your steps' : nameOf(person.personId)}</h2>
                <span>
                  {doneCount(rows)} of {rows.length} done
                </span>
              </div>
              <ReviewList
                personId={person.personId}
                rows={rows}
                editable={alone}
                onChange={change}
                byId={byId}
                askedForReps={askedForReps}
              />
            </div>
          );
        })}
      </div>

      <footer className="review-actions">
        {alone ? (
          <Button variant="primary" size="lg" onClick={save}>
            Save
          </Button>
        ) : (
          <div className="review-actions-row">
            <Button variant="secondary" size="lg" onClick={() => setEditing(0)}>
              Edit by person
            </Button>
            <Button variant="primary" size="lg" onClick={save}>
              Log everything
            </Button>
          </div>
        )}
        <Button variant="ghost" size="sm" onClick={discard} className="review-discard">
          Discard this routine
        </Button>
      </footer>
    </section>
  );
}

function ReviewList({ personId, rows, editable, onChange, byId, askedForReps = false }) {
  return (
    <ul className="review-list">
      {rows.map((row) => (
        <ReviewRow
          key={row.index}
          personId={personId}
          row={row}
          exercise={byId.get(String(row.exerciseId)) ?? { id: row.exerciseId }}
          editable={editable}
          onChange={onChange}
          askedForReps={askedForReps}
        />
      ))}
    </ul>
  );
}

function numberOrNull(value) {
  if (value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function repsFieldId(personId, index) {
  return `review-${personId}-${index}-reps`;
}

function ReviewRow({ personId, row, exercise, editable, onChange, askedForReps }) {
  const id = `review-${personId}-${row.index}`;
  // Only whether this row's time sheet is open: nothing to keep across a person switch.
  const [timeOpen, setTimeOpen] = useState(false);
  const counted = row.saved || row.ticked;
  const missing = needsReps(row);
  return (
    <li className={`review-row${counted ? '' : ' review-row--off'}`}>
      <div className="review-row-main">
        {row.saved ? (
          <span className="review-saved">Saved</span>
        ) : editable ? (
          <input
            id={`${id}-tick`}
            type="checkbox"
            className="review-tick"
            checked={row.ticked}
            aria-label={`Log ${row.exerciseName}`}
            onChange={(e) => onChange(personId, row.index, { ticked: e.target.checked })}
          />
        ) : null}
        <ExerciseThumb exercise={exercise} />
        <span className="review-name">{row.exerciseName}</span>
        <span className={`review-result${missing ? ' review-result--needs' : ''}`}>{rowText(row)}</span>
      </div>
      {editable && !row.saved && row.ticked && (
        <div className="review-fields">
          {row.timed && (
            // A hold's time can be lowered (or raised): a Countdown left as it is counts as held for
            // all of it, records included (SetMeasures#ranksOnValue).
            <label htmlFor={`${id}-time`}>
              Time
              <Button id={`${id}-time`} variant="secondary" onClick={() => setTimeOpen(true)}>
                {formatRestTime(rowSet({ ...row, saved: false })?.durationSeconds ?? 0)}
              </Button>
            </label>
          )}
          <label htmlFor={`${id}-weight`}>
            {row.timed ? `Added (${row.unit})` : `Weight (${row.unit})`}
            <Input
              id={`${id}-weight`}
              type="number"
              inputMode="decimal"
              min="0"
              placeholder="Not recorded"
              value={row.weight ?? ''}
              onChange={(e) => onChange(personId, row.index, { weight: numberOrNull(e.target.value) })}
            />
          </label>
          {!row.timed && (
            <label htmlFor={`${id}-reps`}>
              Reps
              <Input
                id={repsFieldId(personId, row.index)}
                type="number"
                inputMode="numeric"
                min="0"
                invalid={askedForReps && missing}
                error={askedForReps && missing ? 'Add reps, or untick this step.' : undefined}
                value={row.reps ?? ''}
                onChange={(e) => onChange(personId, row.index, { reps: numberOrNull(e.target.value) })}
              />
            </label>
          )}
        </div>
      )}
      {timeOpen && (
        <DurationPickerSheet
          title="Time"
          valueSeconds={rowSet({ ...row, saved: false })?.durationSeconds ?? 0}
          onChange={(seconds) => onChange(personId, row.index, { seconds: seconds || null })}
          onClose={() => setTimeOpen(false)}
        />
      )}
    </li>
  );
}

function PersonPager({ run, index, nameOf, rowsByPerson, byId, onChange, onMove, onDone, askedForReps }) {
  const person = run.people[index];
  const touchX = useRef(null);
  const total = run.people.length;

  function onTouchStart(e) {
    touchX.current = e.touches?.[0]?.clientX ?? null;
  }
  function onTouchEnd(e) {
    const start = touchX.current;
    touchX.current = null;
    const end = e.changedTouches?.[0]?.clientX;
    if (start == null || end == null) return;
    if (end - start > SWIPE_PX) onMove(index - 1);
    else if (start - end > SWIPE_PX) onMove(index + 1);
  }

  return (
    <section
      className="player player--review"
      aria-label="Edit by person"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="player-top">
        <div className="player-top-side">
          <IconButton icon={IconChevronLeft} label="Previous person" onClick={() => onMove(index - 1)} disabled={index === 0} />
        </div>
        <div className="player-heading">
          <span className="player-routine-name">{nameOf(person.personId)}</span>
          <span className="player-step-count">
            {index + 1} of {total}
          </span>
        </div>
        <div className="player-top-side player-top-side--end">
          <IconButton
            icon={IconChevronRight}
            label="Next person"
            onClick={() => onMove(index + 1)}
            disabled={index === total - 1}
          />
        </div>
      </div>
      <div className="review-body">
        <div className="review-card">
          <ReviewList
            personId={person.personId}
            rows={rowsByPerson[person.personId]}
            editable
            onChange={onChange}
            byId={byId}
            askedForReps={askedForReps}
          />
        </div>
      </div>
      <footer className="review-actions">
        <Button variant="primary" size="lg" onClick={onDone}>
          Done editing
        </Button>
      </footer>
    </section>
  );
}
