import { useMemo, useRef, useState } from 'react';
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
import { flattenHistory } from '../../lib/historySync';
import { queryKeys } from '../../api/queryKeys';
import { editRow, reviewRows, reviewWrites, rowSet, savedSummary } from '../../utils/timedReview';
import { formatSetSpaced } from '../../utils/formatSet';
import { LOG_PATH } from '../log/searchRoute';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import Input from '../shared/Input';
import { IconChevronDown, IconChevronLeft, IconChevronRight } from '../shared/icons';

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
  if (row.skipped && !row.ticked) return 'Skipped';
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
  const { endRoutineFor, activePersonId } = useAppState();
  const { openConfirm, setEndSheet, showToast } = useUI();
  const { exercises } = useExercises();
  const [editing, setEditing] = useState(null); // index into run.people while paging, else null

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
      for (const p of run.people) endRoutineFor(p.personId, p.runKey);
      play.clear();
    }, { title: 'Discard this routine?', confirmLabel: 'Discard', destructive: true });
  }

  function save() {
    let you = null;
    for (const person of run.people) {
      const rows = rowsByPerson[person.personId];
      for (const vars of reviewWrites(run, person.personId, rows)) {
        dispatchDurableWrite(queryClient, LOG_SET_MUTATION_KEY, vars);
      }
      const isYou = String(person.personId) === String(activePersonId);
      if (isYou && runInLiveWorkout(queryClient, person)) {
        you = { person, rows };
      } else {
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
        onChange={change}
        onMove={(next) => setEditing(Math.max(0, Math.min(run.people.length - 1, next)))}
        onDone={() => setEditing(null)}
      />
    );
  }

  return (
    <section className="player player--over" aria-label="Routine review">
      <div className="player-top">
        <IconButton icon={IconChevronDown} label="Minimize player" onClick={goBack} size={22} />
        <div className="player-heading">
          <span className="player-routine-name">{run.routineName ?? 'Routine'}</span>
          <span className="player-step-count">Complete · review and save</span>
        </div>
      </div>
      {run.people.map((person) => (
        <div key={person.personId} className="player-over-person">
          {!alone && <h2>{nameOf(person.personId)}</h2>}
          <ReviewList
            personId={person.personId}
            rows={rowsByPerson[person.personId]}
            editable={alone}
            onChange={change}
          />
        </div>
      ))}
      <div className="player-over-actions">
        {alone ? (
          <Button variant="primary" onClick={save}>
            Save
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => setEditing(0)}>
              Edit by person
            </Button>
            <Button variant="primary" onClick={save}>
              Log everything
            </Button>
          </>
        )}
      </div>
      <div className="player-over-actions">
        <Button variant="secondary" onClick={goBack}>
          Not now
        </Button>
        <Button variant="danger" onClick={discard}>
          Discard
        </Button>
      </div>
    </section>
  );
}

function ReviewList({ personId, rows, editable, onChange }) {
  return (
    <ul className="review-list">
      {rows.map((row) => (
        <ReviewRow key={row.index} personId={personId} row={row} editable={editable} onChange={onChange} />
      ))}
    </ul>
  );
}

function numberOrNull(value) {
  if (value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function ReviewRow({ personId, row, editable, onChange }) {
  const id = `review-${personId}-${row.index}`;
  const counted = row.saved || row.ticked;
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
        <span className="review-name">{row.exerciseName}</span>
        <span className="player-over-result">{rowText(row)}</span>
      </div>
      {editable && !row.saved && row.ticked && (
        <div className="review-fields">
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
                id={`${id}-reps`}
                type="number"
                inputMode="numeric"
                min="0"
                value={row.reps ?? ''}
                onChange={(e) => onChange(personId, row.index, { reps: numberOrNull(e.target.value) })}
              />
            </label>
          )}
        </div>
      )}
    </li>
  );
}

function PersonPager({ run, index, nameOf, rowsByPerson, onChange, onMove, onDone }) {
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
      className="player player--over"
      aria-label="Edit by person"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="player-top review-pager-top">
        <IconButton icon={IconChevronLeft} label="Previous person" onClick={() => onMove(index - 1)} disabled={index === 0} />
        <div className="player-heading">
          <span className="player-routine-name">{nameOf(person.personId)}</span>
          <span className="player-step-count">
            {index + 1} of {total}
          </span>
        </div>
        <IconButton
          icon={IconChevronRight}
          label="Next person"
          onClick={() => onMove(index + 1)}
          disabled={index === total - 1}
        />
      </div>
      <div className="player-over-person">
        <ReviewList personId={person.personId} rows={rowsByPerson[person.personId]} editable onChange={onChange} />
      </div>
      <div className="player-over-actions">
        <Button variant="primary" onClick={onDone}>
          Done
        </Button>
      </div>
    </section>
  );
}
