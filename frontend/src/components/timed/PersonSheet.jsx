import { useMemo, useState } from 'react';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { doingAt, stepOptions, targetFor } from '../../utils/stepAlternatives';
import { SEGMENT } from '../../utils/timedPlay';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import PersonCircle from '../shared/PersonCircle';
import { IconPlus } from '../shared/icons';
import { SwapChoices } from '../swap/SwapSheet';
import { usePlayPeople } from './playPeople';
import { barDetail, clockText, targetText } from './playText';
import { useCanJoin, useJoinRun } from './useJoinRun';

// One person's sheet in the player, from their name (Nate, 2026-12-26: it replaced the people button and its
// drop-out list): the exercise they do here, marking them done, dropping out, and adding somebody. On your
// own it is only the swap.
//
// A swap is for today, from this step on, and closes the sheet: one tap in the middle of a set. Keeping it
// for next time is asked in the review, not while the clock runs.
export default function PersonSheet({ personId, index, view, together, onClose }) {
  const play = useTimedPlay();
  const { run } = play;
  const personOf = usePlayPeople();
  const { exercises } = useExercises();
  const byId = useMemo(() => new Map(exercises.map((e) => [String(e.id), e])), [exercises]);
  const canJoin = useCanJoin();
  const join = useJoinRun();
  const [adding, setAdding] = useState(false);

  const person = personOf(personId);
  const step = index == null ? null : run.steps[index];
  const doing = step ? doingAt(run, index, personId) : null;
  const now = view.kind === SEGMENT.STEP && view.stepIndex === index;
  const coming = view.kind !== SEGMENT.STEP && view.nextStepIndex === index;
  const isIn = view.people.some((id) => String(id) === String(personId));
  const checked = view.checks.map(String).includes(String(personId));
  const canCheck = together && isIn && now && view.waits && view.people.length > 1;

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
  const title = together ? (
    <span className="player-person-title">
      <PersonCircle personId={personId} size={36} className="player-lane-avatar" />
      <span>
        {person.name}
        {when && <span className="player-person-when">{when}</span>}
      </span>
    </span>
  ) : (
    `Swap ${step?.exerciseName ?? 'exercise'}`
  );

  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      {step && (
        <SwapChoices
          label={`Exercise for ${person.name}`}
          options={stepOptions({ ...step, chosen: step.chosen?.[personId] }, doing)}
          value={doing.exerciseId}
          onPick={(exercise) => {
            play.swap(personId, index, exercise);
            onClose();
          }}
          exerciseOf={(id) => byId.get(String(id))}
          catalog={exercises}
          detailOf={(option) => targetText(targetFor(step, personId, option))}
        />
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
