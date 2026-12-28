import { useId, useState } from 'react';
import {
  CIRCUIT_NAME_MAX,
  COUNTDOWN,
  UNTIL_DONE,
  countsSets,
  restText,
  roundRestOf,
} from '../../utils/timedSteps';
import { timingOf } from '../../utils/circuitTiming';
import Button from '../shared/Button';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import Input from '../shared/Input';
import { IconPencil } from '../shared/icons';
import Modal from '../shared/Modal';
import SegmentedToggle from '../shared/SegmentedToggle';
import { titleOf } from './BuilderBoxes';
import SettingButton from './SettingButton';

// Everything about one box of the builder (BuilderBoxes.jsx) in one sheet: its name, its order, every time in
// it, and what can be done with it. The timed builder's and the self-paced one's, whose boxes have no times.
// Exercises on their own have the same sheet for their times; naming them makes them a circuit that plays once.
export default function CircuitSheet({ group, several, timed, nameOf, onChange, onPickTime, onMove, onDuplicate, onUngroup, onRemove, onClose }) {
  const titleId = useId();
  const { circuit, index, loose, rounds, steps } = group;
  const repeats = rounds > 1;
  const ungroup = circuit && !loose;
  const act = (action) => () => {
    onClose();
    action();
  };
  const title = titleOf(group);
  return (
    <Modal
      align="bottom"
      width={480}
      title={circuit ? <CircuitTitle id={titleId} title={title} circuit={circuit} onRename={(to) => onChange(index, { name: to })} /> : title}
      labelledBy={circuit ? titleId : undefined}
      initialFocus="dialog"
      onClose={onClose}
    >
      {/* Self-paced, one at a time is what any exercises do, so it is offered only where it is set. */}
      {circuit && repeats && steps.length > 1 && (timed || circuit.oneAtATime) && <Order circuit={circuit} onChange={(patch) => onChange(index, patch)} />}
      {timed && <Times group={group} nameOf={nameOf} onPick={onPickTime} />}
      {(several || ungroup) && (
        <div className="circuit-sheet-move">
          {several && (
            <>
              <Button variant="secondary" disabled={index === 0} onClick={act(() => onMove(index, -1))}>
                Move up
              </Button>
              <Button variant="secondary" disabled={group.last} onClick={act(() => onMove(index, 1))}>
                Move down
              </Button>
            </>
          )}
          {ungroup && (
            <Button variant="secondary" onClick={act(() => onUngroup(index))}>
              Ungroup
            </Button>
          )}
        </div>
      )}
      <div className="step-editor-buttons">
        {circuit && timed && (several || repeats) && (
          <Button variant="secondary" onClick={act(() => onDuplicate(index))}>
            Duplicate
          </Button>
        )}
        {several && (
          <Button variant="secondary" className="step-editor-remove" onClick={act(() => onRemove(index, title))}>
            Remove
          </Button>
        )}
        <Button variant="primary" className="step-editor-done" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}

// The sheet's own title is what is renamed, in its place (Nate, Dec 27), with the pencil the box has beside its
// name. Emptied, it goes back to the name Huddle gives it, which the empty field shows.
function CircuitTitle({ id, title, circuit, onRename }) {
  const [renaming, setRenaming] = useState(false);
  if (!renaming) {
    return (
      <button type="button" className="circuit-sheet-title pressable" aria-label={`Rename ${title}`} onClick={() => setRenaming(true)}>
        <span id={id}>{title}</span>
        <IconPencil size={16} />
      </button>
    );
  }
  return (
    <>
      <span id={id} className="sr-only">
        {title}
      </span>
      <Input
        autoFocus
        aria-label="Name"
        className="circuit-sheet-title-field"
        value={circuit.name ?? ''}
        placeholder={circuit.name ? undefined : title}
        maxLength={CIRCUIT_NAME_MAX}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => onRename(e.target.value || null)}
        // To the sheet itself, as when it opened: no ring around the new name, and Tab goes on from here.
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.closest('[role="dialog"]').focus()}
        onBlur={() => {
          onRename(circuit.name?.trim() || null);
          setRenaming(false);
        }}
      />
    </>
  );
}

// The words for the two orders, here and in Help.
export const ORDERS = [
  { value: 'around', label: 'Rotate through', hint: (rounds) => `Every exercise once, then around again, ${rounds} times.` },
  { value: 'each', label: 'One at a time', hint: (rounds) => `Straight sets: all ${rounds} sets of an exercise, then the next one.` },
];

function Order({ circuit, onChange }) {
  const value = circuit.oneAtATime ? 'each' : 'around';
  return (
    <div className="circuit-sheet-order">
      <span className="routine-builder-label">How it repeats</span>
      <SegmentedToggle fill ariaLabel="How it repeats" value={value} onChange={(v) => onChange({ oneAtATime: v === 'each' })} options={ORDERS.map((o) => ({ label: o.label, value: o.value }))} />
      <p className="routine-step-setting-hint">{ORDERS.find((o) => o.value === value).hint(circuit.rounds)}</p>
    </div>
  );
}

// What each time of a box is called, on its row and on its wheel. Where the repeats are sets, one at a time, a
// time is of one set.
function timeLabels({ circuit, rounds, steps }) {
  const perSet = countsSets(circuit, steps.length);
  return {
    time: perSet && rounds > 1 ? 'Time per set' : steps.length > 1 ? 'Time per exercise' : 'Time',
    rest: circuit?.oneAtATime ? 'Rest between exercises' : 'Rest after each exercise',
    round: `Rest between ${perSet ? 'sets' : 'rounds'}`,
  };
}

function Times({ group, nameOf, onPick }) {
  const { circuit, rounds, steps } = group;
  const list = steps.map(({ step }) => step);
  const several = list.length > 1;
  const time = timingOf(list, 'time');
  const rest = timingOf(list, 'rest');
  const labels = timeLabels(group);
  return (
    <div className="circuit-sheet-times">
      <SettingButton
        label={labels.time}
        ariaLabel={labels.time}
        value={time.value}
        exceptions={exceptionsOf(time, nameOf)}
        onClick={() => onPick('time')}
      />
      {several && (
        <SettingButton
          label={labels.rest}
          ariaLabel={labels.rest}
          value={rest.value}
          exceptions={exceptionsOf(rest, nameOf)}
          onClick={() => onPick('rest')}
        />
      )}
      {circuit && rounds > 1 && (
        <SettingButton label={labels.round} ariaLabel={labels.round} value={restText(roundRestOf(circuit)) ?? 'None'} onClick={() => onPick('round')} />
      )}
    </div>
  );
}

// Who has a time of their own: by name while there are one or two, then how many.
function exceptionsOf({ mixed, hasUsual, others }, nameOf) {
  if (!mixed) return [];
  if (!hasUsual) return [{ name: 'Set on each exercise' }];
  if (others.length > 2) return [{ name: `${others.length} exercises have their own` }];
  return others.map(({ step, text }) => ({ name: nameOf(step), text }));
}

// One time or rest of a box, on the app's own wheel: 'time' and 'rest' go to every exercise in it, 'round' is
// between its rounds and 'after' before the next circuit. Until done and Until ready are this sheet's own until
// Done, like the wheel, and picking a time unticks them at once (Duet, Dec 11).
export function CircuitTimeSheet({ field, group, nextName, nameOf, onEvery, onChange, onClose }) {
  const { circuit, index, steps } = group;
  const list = steps.map(({ step }) => step);
  const round = countsSets(circuit, list.length) ? 'set' : 'round';
  const labels = timeLabels(group);
  const timing = field === 'time' || field === 'rest' ? timingOf(list, field) : null;
  const { title, seconds, waits } = {
    time: { title: labels.time, seconds: timing?.seconds, waits: timing?.untilDone },
    rest: { title: labels.rest, seconds: timing?.seconds },
    round: { title: labels.round, seconds: circuit?.roundRestSeconds, waits: circuit?.roundRestUntilReady },
    after: { title: `Rest before ${nextName}`, seconds: circuit?.restAfterSeconds, waits: circuit?.restAfterUntilReady },
  }[field];
  const [waiting, setWaiting] = useState(waits === true);
  const [picked, setPicked] = useState(false);

  function save(value) {
    // Done with the wheel untouched keeps the time as it was, hidden under Until ready.
    const time = !picked && !timing ? (seconds ?? null) : value > 0 ? value : null;
    if (field === 'time') {
      if (waiting) onEvery({ stepMode: UNTIL_DONE });
      else if (time) onEvery({ stepMode: COUNTDOWN, durationSeconds: time });
    } else if (field === 'rest') onEvery({ restAfterSeconds: time });
    else if (field === 'round') onChange(index, { roundRestSeconds: time, roundRestUntilReady: waiting });
    else onChange(index, { restAfterSeconds: time, restAfterUntilReady: waiting });
  }

  const asked = field === 'rest' ? list.length - 1 : list.length;
  return (
    <DurationPickerSheet
      title={title}
      valueSeconds={seconds ?? 0}
      clearable={field !== 'time'}
      doneLabel={timing?.mixed ? `Use for ${asked === 2 ? 'both' : `all ${asked}`}` : 'Done'}
      onDraftChange={(value) => {
        setPicked(true);
        if (value > 0) setWaiting(false);
      }}
      onChange={save}
      onClose={onClose}
    >
      {timing?.mixed && <p className="circuit-replaces">{replacesText(timing, nameOf, field)}</p>}
      {field !== 'rest' && (
        <label className="routine-builder-toggle routine-round-ready">
          <input type="checkbox" checked={waiting} onChange={(e) => setWaiting(e.target.checked)} aria-label={field === 'time' ? 'Until done' : 'Until ready'} />
          <span>
            <strong>{field === 'time' ? 'Until done' : 'Until ready'}</strong>
            <br />
            <span>
              {field === 'time' ? 'No countdown. Waits for a tap.' : `Waits for a tap before ${field === 'round' ? `the next ${round}` : nextName}.`}
            </span>
          </span>
        </label>
      )}
    </DurationPickerSheet>
  );
}

// Said before it happens: a time for every exercise takes the place of the ones set on their own.
function replacesText({ hasUsual, others }, nameOf, kind) {
  if (!hasUsual) return `This replaces the ${kind}s set on each exercise.`;
  if (others.length > 2) return `This also changes the ${others.length} exercises with their own ${kind}.`;
  return `This also changes ${others.map(({ step, text }) => `${nameOf(step)} (${text})`).join(' and ')}.`;
}
