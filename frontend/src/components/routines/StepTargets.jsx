import { useEffect, useRef, useState } from 'react';
import { useAppState } from '../../context/AppStateContext';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import { LOAD_BODYWEIGHT, loadTypeOf, weightLabel } from '../../utils/exerciseLoad';
import { targetIn } from '../../utils/formulas';
import { SETS_MAX, setCountOf, targetFieldsFor } from '../../utils/timedSteps';
import IconButton from '../shared/IconButton';
import { IconMinus, IconPlus } from '../shared/icons';
import { RoundHeadings, RoundLine, RoundSwitch } from './RoundLines';
import { AddRow } from './SettingButton';
import TargetField from './TargetField';
import { aimedRow, rowHasRange, targetUnitOf } from './routineDraft';

// One person's targets for one step: how many sets, the weight and the reps, one for all of them or one each. Drawn
// once, for the routine builder's step sheet and for a program's workout with numbers of its own
// (WorkoutNumbers.jsx). The draft they change is routineDraft.js's in both.

// Which numbers a target asks for (utils/timedSteps.js#targetFieldsFor): a rep exercise both, a weighted
// Time exercise (a carry) the weight, any other Time exercise neither. Unknown (a catalog still loading)
// asks both.
function fieldsOf(exercise) {
  return exercise ? targetFieldsFor(exercise) : { weight: true, reps: true };
}

// One person's own targets for one step of a timed routine ("Your targets", phase 2a). A step that repeats
// can have a target per round (V176): the switch above the numbers turns its one "Every round" line into a
// line each. Weight and reps go together, so a Time exercise has no switch. `noun` is what a time around is:
// 'round', or 'set' where one exercise is done again. One quiet row until it is wanted.
export function TimedTargets({ row: own, exercise, position, label, rounds, noun, split, onSplitTargets, onRange, onClearTarget = null, ...lines }) {
  const fields = fieldsOf(exercise);
  const row = aimedRow(own);
  const [range, setRange, showRange] = useRange(row, onRange);
  const { open, toggle, focusRef } = useTargetsOpen(() => row.targetWeight != null || row.targetReps != null || split != null);
  if (!fields.weight && !fields.reps) return null;
  if (!open) return <AddRow label={label} ariaLabel={addLabel(label, position)} buttonRef={focusRef} onClick={() => toggle(true)} />;
  const repeats = rounds > 1;
  const canSplit = repeats && fields.weight && fields.reps;
  const each = canSplit ? split : null;
  return (
    <div className="routine-step-targets" role="group" aria-label={`${label}: ${position}`} tabIndex={-1} ref={focusRef}>
      <TargetsHead label={label} own={own} onClear={onClearTarget} onShowRange={showRange} onClose={() => toggle(false)} />
      {canSplit && (
        <RoundSwitch label={`Different weight and reps each ${noun}`} checked={each != null} onChange={(on) => onSplitTargets(row.key, on)} />
      )}
      {fields.reps && <RoundSwitch label="Rep range" checked={range} onChange={setRange} />}
      <TargetLines {...lines} row={row} range={range} exercise={exercise} position={position} each={each} noun={noun} all={repeats ? `Every ${noun}` : 'Target'} />
      {row.planTarget && fields.reps && <PlanHint />}
    </div>
  );
}

// "Rep range" stays on while the sheet is open, with its boxes empty too. The last answer only shows or hides those
// boxes: changing the draft is what makes a plan's reps this person's own.
function useRange(row, onRange) {
  const [range, setRange] = useState(() => rowHasRange(row));
  return [
    range,
    (on) => {
      setRange(on);
      onRange(row.key, on);
    },
    setRange,
  ];
}

// Under a person's boxes where the sets and reps in them are the plan's (utils/planTargets.js).
function PlanHint() {
  const { activePersonId } = useAppState();
  const somebodyElse = useSomebodyElse(activePersonId);
  return <p className="routine-step-hint">The sets and reps are the plan’s. What you change here is only for {somebodyElse ?? 'you'}.</p>;
}

// A step's targets are open while its sheet is, once there is or was one: emptying the last box must not take the
// boxes away from under the keyboard. Add and Clear replace each other, so each hands the focus to what took its place.
function useTargetsOpen(hasTarget) {
  const [open, setOpen] = useState(hasTarget);
  const [toggled, setToggled] = useState(false);
  const focusRef = useRef(null);
  useEffect(() => {
    if (toggled) focusRef.current?.focus();
  }, [open, toggled]);
  const toggle = (next) => {
    setOpen(next);
    setToggled(true);
  };
  return { open, toggle, focusRef };
}

// The heading and "Clear targets", which is there only where there is something of their own to clear. The plan's
// targets, where there are any, show again in their place, so the boxes stay. `stays`: they do without a plan too.
function TargetsHead({ label, own, stays = false, onClear, onShowRange, onClose }) {
  const clearable = onClear && (hasOwn(own) || !(stays || own.plan));
  function clear() {
    onClear(own.key);
    const plan = aimedRow({ plan: own.plan });
    onShowRange(rowHasRange(plan));
    if (!plan.planTarget) onClose();
  }
  return (
    <div className="routine-targets-head">
      <span className="routine-builder-label">{label}</span>
      {clearable && (
        <button type="button" className="routine-targets-clear pressable" onClick={clear}>
          Clear targets
        </button>
      )}
    </div>
  );
}

const hasOwn = (row) => row.targetSetCount != null || row.targetSets != null || row.targetWeight != null || row.targetReps != null;

const addLabel = (label, position) => `Add ${label.replace(/^Your/, 'your')}: ${position}`;

// On the row of a self-paced exercise with no targets, and what its boxes are for: there to be found, and plainly not
// something left to do (Nate, 2027-01-01). Null where it has nothing to aim for.
export function optionalTargets(exercise, grouped) {
  const fields = fieldsOf(exercise);
  const asks = [!grouped && 'sets', fields.weight && !(fields.reps && loadTypeOf(exercise) === LOAD_BODYWEIGHT) && 'weight', fields.reps && 'reps'].filter(Boolean);
  if (asks.length === 0) return null;
  const words = asks.length > 2 ? `${asks.slice(0, -1).join(', ')} and ${asks[asks.length - 1]}` : asks.join(' and ');
  return `${words[0].toUpperCase()}${words.slice(1)} (optional)`;
}

// The same for a self-paced routine, where a target also says how many sets (V180). Its boxes are open from the start,
// empty and saying "(optional)": behind "Add", people didn't find them (Nate, 2027-01-01). Opening them changes nothing.
// The first number typed means three sets until they say how many. A hold's target is its number of sets alone.
//
// In a superset or circuit (`rounds`) the group's rounds are how many, so there is no Sets here, and a hold has
// nothing to aim for. No `onClearTarget`: they are cleared some other way (WorkoutNumbers.jsx).
export function SetTargets({ row: own, exercise, position, label, rounds, noun, split, onSplitTargets, onRange, onSetCount, onTarget, onClearTarget = null, ...lines }) {
  const fields = fieldsOf(exercise);
  const row = aimedRow(own);
  const [range, setRange, showRange] = useRange(row, onRange);
  const group = useRef(null);
  const grouped = rounds > 1;
  if (grouped && !fields.weight && !fields.reps) return null;
  const count = grouped ? rounds : setCountOf(row);
  const canSplit = count > 1 && fields.weight && fields.reps;
  const none = !hasOwn(own) && !row.planTarget;
  const aim = (key, patch) => {
    if (!grouped && none && Object.values(patch).some((value) => value != null)) onSetCount(key);
    onTarget(key, patch);
  };
  return (
    <div className="routine-step-targets" role="group" aria-label={`${label}: ${position}`} tabIndex={-1} ref={group}>
      <TargetsHead label={none ? `${label} (optional)` : label} own={own} stays onClear={onClearTarget} onShowRange={showRange} onClose={() => group.current?.focus()} />
      {!grouped && (
        <div className="routine-targets-sets">
          <span>Sets</span>
          <div className="routine-rounds-stepper" role="group" aria-label="Sets">
            <IconButton icon={IconMinus} label="Fewer sets" disabled={!(count > 1)} onClick={() => onSetCount(row.key, count - 1)} />
            <span className="routine-rounds-value" aria-live="polite">
              {count ?? (none ? 0 : '–')}
            </span>
            <IconButton icon={IconPlus} label="More sets" disabled={count >= SETS_MAX} onClick={() => onSetCount(row.key, (count ?? 0) + 1)} />
          </div>
        </div>
      )}
      {canSplit && (
        <RoundSwitch label={`Different weight and reps each ${noun}`} checked={split != null} onChange={(on) => onSplitTargets(row.key, on)} />
      )}
      <TargetLines {...lines} onTarget={aim} row={row} range={range} exercise={exercise} position={position} each={canSplit ? split : null} noun={noun} all={count === 1 ? 'Target' : `Every ${noun}`} />
      {fields.reps && <RoundSwitch label="Rep range" checked={range} onChange={setRange} />}
      {row.planTarget && <PlanHint />}
      {(fields.weight || fields.reps) && <p className="routine-step-hint">{`Leave ${fields.reps ? 'these' : 'this'} blank to start from last time.`}</p>}
    </div>
  );
}

// The boxes: one line for all of them, or one each. The draft holds numbers; each field keeps its own text
// so "12." can be typed on the way to "12.5". Nothing half-typed is ever saved: a value that isn't a number
// yet leaves the draft as it was.
function TargetLines({ row, exercise, position, each, noun, all, range, defaultUnit, onTarget, onRoundTarget }) {
  const fields = fieldsOf(exercise);
  if (!fields.weight && !fields.reps) return null;
  const unit = defaultUnit ?? targetUnitOf(row);
  const boxes = (target, name, onCommit) => ({
    weight: fields.weight && (
      <TargetField
        ariaLabel={`Target weight${name}: ${position}`}
        value={targetIn(target, unit).targetWeight}
        decimal
        onCommit={(targetWeight) => onCommit({ targetWeight })}
      />
    ),
    reps: fields.reps && (
      <>
        <TargetField
          ariaLabel={`Target reps${range ? ' from' : ''}${name}: ${position}`}
          value={target.targetReps}
          onCommit={(targetReps) => onCommit({ targetReps })}
        />
        {range && (
          <>
            <span aria-hidden="true">to</span>
            <TargetField
              ariaLabel={`Target reps up to${name}: ${position}`}
              value={target.targetRepsMax}
              onCommit={(targetRepsMax) => onCommit({ targetRepsMax })}
            />
          </>
        )}
      </>
    ),
  });
  return (
    <div className={range ? 'round-lines--range' : undefined}>
      <RoundHeadings
        weight={fields.weight && weightLabel(loadTypeOf(exercise), unit)}
        reps={fields.reps && 'Reps'}
      />
      {each ? (
        each.map((target, i) => (
          <RoundLine
            key={i}
            label={`${noun === 'set' ? 'Set' : 'Round'} ${i + 1}`}
            {...boxes(target, `, ${noun} ${i + 1}`, (patch) => onRoundTarget(row.key, i, patch))}
          />
        ))
      ) : (
        <RoundLine label={all} {...boxes(row, '', (patch) => onTarget(row.key, patch))} />
      )}
    </div>
  );
}
