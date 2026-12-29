import { useId, useState } from 'react';
import {
  CIRCUIT_NAME_MAX,
  COUNTDOWN,
  COUNTDOWN_SECONDS,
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

// Everything about one box of the builder (BuilderBoxes.jsx) in one sheet: its name, every time in
// it, and what can be done with it. The timed builder's and the self-paced one's, whose boxes have no times.
// An empty circuit has a name and Remove. Exercises on their own have the same sheet for their times; naming them makes them a circuit that plays once.
export default function CircuitSheet({ group, several, timed, nameOf, onChange, onPickTime, onMove, onDuplicate, onUngroup, onRemove, onClose }) {
  const titleId = useId();
  const { circuit, index, loose, rounds, empty } = group;
  const repeats = rounds > 1;
  const ungroup = circuit && !loose && !empty;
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
      {timed && !empty && <Times group={group} nameOf={nameOf} onPick={onPickTime} />}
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
        {circuit && timed && !empty && (several || repeats) && (
          <Button variant="secondary" onClick={act(() => onDuplicate(index))}>
            Duplicate
          </Button>
        )}
        {(several || empty) && (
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

// What each time of a box is called, on its row and on its wheel. One exercise's repeats are sets.
function timeLabels({ circuit, rounds, steps }) {
  const perSet = countsSets(circuit, steps.length);
  return {
    time: perSet && rounds > 1 ? 'Time per set' : steps.length > 1 ? 'Time per exercise' : 'Time',
    rest: 'Rest after each exercise',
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

// What the rest before a new round starts at when it was Until ready and never had a time.
const REST_SECONDS = 60;

// One time or rest of a box, on the app's own wheel: 'time' and 'rest' go to every exercise in it, 'round' is
// between its rounds and 'after' before the next circuit. What can also wait for a tap has the switch of an
// exercise's own sheet above it (Nate, Dec 28), and the wheel only while it counts down. All of it is this
// sheet's own until Done.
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
  const isTime = field === 'time';
  // Never 0:00 for what had no time yet. A rest that counts down can be none, so that one stays 0:00.
  const start = seconds || (isTime ? COUNTDOWN_SECONDS : waits ? REST_SECONDS : 0);

  function save(value) {
    // While it waits, a time somebody set is kept for when it counts down again; the one it started at isn't.
    const time = waiting && value === start ? (seconds ?? null) : value;
    if (isTime) {
      const kept = time > 0 ? { durationSeconds: time } : {};
      if (waiting) onEvery(value === start ? { stepMode: UNTIL_DONE } : { stepMode: UNTIL_DONE, ...kept });
      else if (time) onEvery({ stepMode: COUNTDOWN, ...kept });
    } else if (field === 'rest') onEvery({ restAfterSeconds: time });
    else if (field === 'round') onChange(index, { roundRestSeconds: time, roundRestUntilReady: waiting });
    else onChange(index, { restAfterSeconds: time, restAfterUntilReady: waiting });
  }

  const asked = field === 'rest' ? list.length - 1 : list.length;
  return (
    <DurationPickerSheet
      title={title}
      valueSeconds={start}
      wheel={!waiting}
      clearable={!isTime}
      doneLabel={timing?.mixed ? `Use for ${asked === 2 ? 'both' : `all ${asked}`}` : 'Done'}
      onChange={save}
      onClose={onClose}
    >
      {timing?.mixed && <p className="circuit-replaces">{replacesText(timing, nameOf, field)}</p>}
      {field !== 'rest' && (
        <div className="circuit-time-kind">
          <SegmentedToggle
            fill
            ariaLabel={`${title}: kind`}
            value={waiting}
            onChange={setWaiting}
            options={[
              { label: 'Countdown', value: false },
              { label: isTime ? 'Until done' : 'Until ready', value: true },
            ]}
          />
          <p className="routine-step-setting-hint">
            {!waiting
              ? 'Counts down and moves on by itself.'
              : isTime
                ? 'Shows the target and waits for a tap.'
                : `Waits for a tap before ${field === 'round' ? `the next ${round}` : nextName}.`}
          </p>
        </div>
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
