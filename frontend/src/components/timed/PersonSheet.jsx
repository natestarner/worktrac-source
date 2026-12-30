import { useMemo, useState } from 'react';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { doingAt, stepOptions, targetFor } from '../../utils/stepAlternatives';
import { SEGMENT } from '../../utils/timedPlay';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import PersonCircle from '../shared/PersonCircle';
import SectionLabel from '../shared/SectionLabel';
import { IconPlus, IconSwap } from '../shared/icons';
import { ExerciseOptions } from '../swap/ExerciseOptions';
import { SwapChoices } from '../swap/SwapSheet';
import { usePlayPeople } from './playPeople';
import { barDetail, clockText, targetText } from './playText';
import { useCanJoin, useJoinRun } from './useJoinRun';

// One person's sheet in the player, from their name (Nate, 2026-12-26: it replaced the people button and its
// drop-out list): the exercise they do here, marking them done, dropping out, and adding somebody. On your
// own it is only the swap.
//
// Swapping is the rare thing here, so the alternatives wait behind Swap and picking one folds them away
// again (Nate, 2026-12-26). On your own the player's own Swap opened this, so they show at once and a pick
// closes the sheet. A swap is for today, from this step on. Keeping it for next time is asked in the
// review, not while the clock runs.
const focusOnMount = (el) => el?.focus();

export default function PersonSheet({ personId, index, view, together, onClose }) {
  const play = useTimedPlay();
  const { run } = play;
  const personOf = usePlayPeople();
  const { exercises } = useExercises();
  const byId = useMemo(() => new Map(exercises.map((e) => [String(e.id), e])), [exercises]);
  const canJoin = useCanJoin();
  const join = useJoinRun();
  const [adding, setAdding] = useState(false);
  // 'closed', 'open', or 'picked': closed again, with the focus back on Swap.
  const [list, setList] = useState(together ? 'closed' : 'open');

  const person = personOf(personId);
  const step = index == null ? null : run.steps[index];
  const doing = step ? doingAt(run, index, personId) : null;
  const now = view.kind === SEGMENT.STEP && view.stepIndex === index;
  const coming = view.kind !== SEGMENT.STEP && view.nextStepIndex === index;
  const isIn = view.people.some((id) => String(id) === String(personId));
  const checked = view.checks.map(String).includes(String(personId));
  const canCheck = together && isIn && now && view.waits && view.people.length > 1;

  const swapped = step && String(doing.exerciseId) !== String(step.exerciseId);
  const detailOf = (option) => targetText(targetFor(step, personId, option));

  if (adding) {
    return (
      <Modal title="Add someone" onClose={onClose} align="bottom" width={480} initialFocus="dialog">
        <ul className="player-people">
          {canJoin.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Bring ${p.name} in`}
                onClick={() => {
                  join(p.id);
                  onClose();
                }}
              >
                Join
              </Button>
            </li>
          ))}
        </ul>
        <p className="player-people-hint">Joining counts from the step on screen.</p>
      </Modal>
    );
  }

  const when = now ? `Now \u00b7 ${clockText(view)}` : coming ? `Next \u00b7 ${barDetail(view)}` : (doing?.exerciseName ?? '');
  const swapTitle = `Swap ${doing?.exerciseName ?? 'exercise'}`;
  const title = together ? (
    <span className="player-person-title">
      <PersonCircle personId={personId} size={36} className="player-lane-avatar" />
      <span>
        {person.name}
        {when && <span className="player-person-when">{when}</span>}
      </span>
    </span>
  ) : (
    swapTitle
  );

  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      {step && list !== 'open' && (
        <ExerciseOptions
          label={`Exercise for ${person.name}`}
          options={[{ ...doing, note: swapped ? `Instead of ${step.exerciseName}` : null }]}
          exerciseOf={(id) => byId.get(String(id))}
          detailOf={detailOf}
          end={() => (
            <Button variant="ghost" size="sm" className="player-person-swap" aria-expanded={false} autoFocus={list === 'picked'} onClick={() => setList('open')}>
              <IconSwap size={16} />
              Swap
            </Button>
          )}
        />
      )}
      {step && list === 'open' && (
        <div ref={together ? focusOnMount : null} tabIndex={-1} className="player-person-choices">
          {together && <SectionLabel>{swapTitle}</SectionLabel>}
          <SwapChoices
            label={`Exercise for ${person.name}`}
            options={stepOptions({ ...step, chosen: step.chosen?.[personId] }, doing)}
            value={doing.exerciseId}
            onPick={(exercise) => {
              if (String(exercise.exerciseId) !== String(doing.exerciseId)) play.swap(personId, index, exercise);
              if (together) setList('picked');
              else onClose();
            }}
            exerciseOf={(id) => byId.get(String(id))}
            catalog={exercises}
            detailOf={detailOf}
          />
        </div>
      )}
      {canCheck && (
        <Button
          variant={checked ? 'secondary' : 'primary'}
          fullWidth
          className="player-person-done"
          onClick={() => {
            play.toggleCheck(personId);
            onClose();
          }}
        >
          {checked ? `${person.name} isn\u2019t done yet` : `Mark ${person.name} done`}
        </Button>
      )}
      {together && isIn && (view.people.length > 1 || canJoin.length > 0) && (
        <div className="player-person-foot">
          {view.people.length > 1 && (
            <Button
              variant="ghost"
              onClick={() => {
                play.removePerson(personId);
                onClose();
              }}
            >
              Drop out
            </Button>
          )}
          {canJoin.length > 0 && (
            <Button variant="ghost" onClick={() => setAdding(true)}>
              <IconPlus size={16} />
              Add someone
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}
