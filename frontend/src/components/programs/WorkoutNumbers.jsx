import { useState } from 'react';
import { targetIn } from '../../utils/formulas';
import { stepTargetText, countsSets, groupsOf, isTimedRoutine, roundsAt, targetFieldsFor, timedTargetText } from '../../utils/timedSteps';
import { withWeekTargets } from '../../utils/programNumbers';
import { writtenStep } from '../../utils/stepAlternatives';
import { SetTargets, TimedTargets } from '../routines/StepTargets';
import {
  aimedRow,
  draftFromRoutine,
  setRowRange,
  setRowRoundTarget,
  setRowSetCount,
  setRowSplit,
  setRowTarget,
  splitTargets,
  stepTargetsOf,
} from '../routines/routineDraft';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import MenuRow from './MenuRow';

// One workout's own targets in the program's builder: the routine's exercises with what they aim for that week,
// and each one's boxes a tap away, the routine builder's own (StepTargets.jsx). A step is this week's own as soon as
// it says something else than the routine, and the routine's again when it says the same, so changing the routine
// later changes every week that didn't ask for its own.
//
// `targets` are this person's own there, and `onChange` gets them, for the draft. `plan` is what somebody else planned
// for that week, which shows where they have none and stays when theirs go.
export default function WorkoutNumbers({ title, weekName, routine, targets, plan, exerciseOf, defaultUnit, onChange, onClose }) {
  const plain = { ...routine, exercises: routine.exercises.map((step) => ({ ...writtenStep(step), chosen: null })) };
  const usual = new Map(stepTargetsOf(draftFromRoutine(plain), defaultUnit).map((t) => [t.stepId, JSON.stringify(t)]));
  const [draft, setDraft] = useState(() => draftFromRoutine(withWeekTargets(plain, { targets, plan })));
  const [openKey, setOpenKey] = useState(null);

  const theirs = (d) => stepTargetsOf(d, defaultUnit).filter((t) => JSON.stringify(t) !== usual.get(t.stepId) && aims(t));
  const changed = new Set(theirs(draft).map((t) => t.stepId));
  const planned = new Set((plan ?? []).map((t) => t.stepId));

  const change = (fn) => {
    const next = fn(draft);
    setDraft(next);
    onChange(theirs(next));
  };
  // Back to the routine's own, or the program's for that week: at one step, or all of them.
  const reset = (key = null) => {
    const { rows } = draftFromRoutine(withWeekTargets(plain, { plan }));
    change((d) => ({ ...d, rows: d.rows.map((r) => (key == null || r.key === key ? rows.find((o) => o.stepId === r.stepId) : r)) }));
  };

  const timed = isTimedRoutine(draft);
  const place = (row) => `${exerciseOf(row.exerciseId)?.name ?? 'Exercise'} (${draft.rows.indexOf(row) + 1} of ${draft.rows.length})`;
  // Something to aim for: not a plain hold in a timed routine or a superset, whose rounds are the group's.
  const asks = (row) => {
    const fields = targetFieldsFor(exerciseOf(row.exerciseId) ?? {});
    return fields.weight || fields.reps || (!timed && roundsAt(draft, row) < 2);
  };
  const text = (row) => (timed ? timedTargetText : stepTargetText)(targetIn(aimedRow(row), defaultUnit), exerciseOf(row.exerciseId), roundsAt(draft, row));

  const isThisWeeks = (row) => changed.has(row.stepId) || (planned.has(row.stepId) && aimedRow(row).planTarget === true);

  const open = openKey == null ? null : draft.rows.find((r) => r.key === openKey);
  if (open) {
    const rounds = roundsAt(draft, open);
    const group = groupsOf(draft, draft.rows).find((g) => g.steps.some(({ step }) => step === open));
    const perSet = group?.circuit != null && countsSets(group.circuit, group.steps.length);
    const own = changed.has(open.stepId);
    const Targets = timed ? TimedTargets : SetTargets;
    return (
      <Modal title={exerciseOf(open.exerciseId)?.name ?? 'Exercise'} onClose={() => setOpenKey(null)} align="bottom" width={480} initialFocus="dialog">
        <p className="program-sheet-sub">{`Only in ${weekName}`}</p>
        <Targets
          row={open}
          exercise={exerciseOf(open.exerciseId)}
          position={place(open)}
          label="Targets"
          rounds={rounds}
          noun={perSet || (!timed && rounds < 2) ? 'set' : 'round'}
          split={splitTargets(open, draft)}
          defaultUnit={defaultUnit}
          onTarget={(key, patch) => change((d) => setRowTarget(d, key, patch, defaultUnit))}
          onSplitTargets={(key, on) => change((d) => setRowSplit(d, key, on))}
          onRoundTarget={(key, index, patch) => change((d) => setRowRoundTarget(d, key, index, patch, defaultUnit))}
          onRange={(key, on) => change((d) => setRowRange(d, key, on))}
          onSetCount={(key, count) => change((d) => setRowSetCount(d, key, count))}
        />
        <div className="step-editor-buttons">
          {own && (
            <Button
              variant="secondary"
              onClick={() => {
                reset(open.key);
                setOpenKey(null);
              }}
            >
              {planned.has(open.stepId) ? 'Use the program’s numbers' : 'Use the routine’s numbers'}
            </Button>
          )}
          <Button variant="primary" className="step-editor-done" onClick={() => setOpenKey(null)}>
            Done
          </Button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      <p className="program-sheet-sub">{`Targets for ${weekName}. Other weeks stay as they are.`}</p>
      <div className="routine-menu" role="group" aria-label={`Targets for ${title}, ${weekName}`}>
        {draft.rows.filter(asks).map((row) => (
          <MenuRow
            key={row.key}
            label={exerciseOf(row.exerciseId)?.name ?? 'Exercise'}
            hint={
              <span className={isThisWeeks(row) ? 'program-numbers-own' : undefined}>
                {[text(row) ?? 'No target', isThisWeeks(row) && 'only this week'].filter(Boolean).join(', ')}
              </span>
            }
            opens
            onClick={() => setOpenKey(row.key)}
          />
        ))}
      </div>
      <div className="step-editor-buttons">
        {changed.size > 0 && (
          <Button variant="secondary" onClick={() => reset()}>
            {planned.size > 0 ? 'Use the program’s numbers' : 'Use the routine’s numbers'}
          </Button>
        )}
        <Button variant="primary" className="step-editor-done" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}

// An emptied step has nothing to stand in for the routine's with, and the server keeps none.
const aims = (t) => t.targetSetCount > 0 || [t, ...(t.targetSets ?? [])].some((s) => s.targetWeight != null || s.targetReps != null);
