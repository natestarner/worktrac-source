import { useId, useState } from 'react';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { count, weekTitle, weeksFromTo } from '../../utils/programWords';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import SheetTitle from '../shared/SheetTitle';
import TextArea from '../shared/TextArea';
import { IconCheck, IconSwap } from '../shared/icons';
import { StepSheetHead } from '../routines/RoutineParts';
import SettingButton, { AddRow } from '../routines/SettingButton';
import { MenuRow } from './ProgramSheets';
import RoutinePickList from './RoutinePickList';
import { moveWeek, setWeekWords } from './programDraft';

// The program builder's sheets, laid out as the routine builder's: a week's as a superset's (CircuitSheet.jsx), a
// routine's as an exercise's.

const titleOf = (week, i) => weekTitle({ number: i + 1, name: week.name?.trim() });

// Renamed from its title, noted, moved, duplicated, removed. Changes take as they are made; Done only closes.
export function WeekOptions({ draft, at, onChange, onDuplicate, onRemove, onClose }) {
  const titleId = useId();
  const { key, name = '', note = '', rows } = draft.weeks[at];
  const [noteOpen, setNoteOpen] = useState(note !== '');
  const pick = (action) => () => {
    onClose();
    action();
  };
  return (
    <Modal
      title={
        <SheetTitle
          id={titleId}
          title={titleOf(draft.weeks[at], at)}
          value={name}
          placeholder={`Name week ${at + 1}, like Easy week`}
          maxLength={FIELD_LIMITS.programWeekName}
          onRename={(to) => onChange((d) => setWeekWords(d, key, { name: to ?? '' }))}
        />
      }
      labelledBy={titleId}
      initialFocus="dialog"
      onClose={onClose}
      align="bottom"
      width={480}
    >
      {noteOpen ? (
        <TextArea
          id="program-week-note"
          aria-label="Note for this week"
          rows={2}
          autoFocus={note === ''}
          value={note}
          onChange={(e) => {
            const text = e.target.value;
            onChange((d) => setWeekWords(d, key, { note: text }));
          }}
          placeholder="How it should feel, or what changes."
          maxLength={FIELD_LIMITS.programWeekNote}
        />
      ) : (
        <AddRow label="Note" ariaLabel="Add a note" onClick={() => setNoteOpen(true)} />
      )}
      {draft.weeks.length > 1 && (
        <div className="circuit-sheet-move program-sheet-move">
          <Button variant="secondary" disabled={at === 0} onClick={pick(() => onChange((d) => moveWeek(d, key, -1)))}>
            Move up
          </Button>
          <Button variant="secondary" disabled={at === draft.weeks.length - 1} onClick={pick(() => onChange((d) => moveWeek(d, key, 1)))}>
            Move down
          </Button>
        </div>
      )}
      <div className="step-editor-buttons">
        {rows.length > 0 && draft.weeks.length > 1 && (
          <Button variant="secondary" onClick={onDuplicate}>
            Duplicate
          </Button>
        )}
        {draft.weeks.length > 1 && (
          <Button variant="secondary" className="step-editor-remove" onClick={pick(onRemove)}>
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

// `place`: { week, row }, as positions. `onWeek` and `onTargets` are null where there is nothing to choose.
export function RoutineOptions({ name, exercise, exerciseCount, ownTargets, place, draft, onReplace, onWeek, onTargets, onEdit, onDuplicate, onRemove, onClose }) {
  const week = draft.weeks[place.week];
  const targets = `Targets for week ${place.week + 1}`;
  return (
    <Modal title={name} onClose={onClose} align="bottom" width={480}>
      <StepSheetHead
        exercise={exercise}
        context={`Week ${place.week + 1} · routine ${place.row + 1} of ${week.rows.length}`}
        end={
          <Button variant="ghost" size="sm" className="review-swap" onClick={onReplace}>
            <IconSwap size={16} />
            Replace
          </Button>
        }
      >
        <span className="routine-step-muscles">{count(exerciseCount, 'exercise')}</span>
      </StepSheetHead>
      <div className="program-sheet-rows">
        {onWeek && <SettingButton label="Week" ariaLabel="Week" value={titleOf(week, place.week)} onClick={onWeek} />}
        {onTargets && (ownTargets
          ? <SettingButton label={targets} ariaLabel={targets} value="Its own" onClick={onTargets} />
          : <AddRow label={targets} ariaLabel={targets} onClick={onTargets} />)}
      </div>
      {onEdit && (
        <Button variant="ghost" size="sm" className="routine-step-about" onClick={onEdit}>
          Edit this routine
        </Button>
      )}
      <div className="step-editor-buttons">
        <Button variant="secondary" onClick={onDuplicate}>
          Duplicate
        </Button>
        <Button variant="secondary" className="step-editor-remove" onClick={onRemove}>
          Remove
        </Button>
        <Button variant="primary" className="step-editor-done" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}

/** The weeks something is duplicated into. `whole`: a week, which takes the place of what is there; a routine joins it. */
export function DuplicateInto({ title, draft, from, whole = false, nameOf, onDuplicate, onClose }) {
  const [picked, setPicked] = useState([]);
  const replaces = whole && draft.weeks.some((w) => picked.includes(w.key) && w.rows.length > 0);
  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480}>
      <div className="program-copy-weeks" role="group" aria-label="Weeks">
        {draft.weeks.map((week, i) => {
          if (whole && i === from) return null;
          const on = picked.includes(week.key);
          const holds = week.rows.map(nameOf).join(', ') || 'No routines yet';
          return (
            <button
              key={week.key}
              type="button"
              className="program-copy-week pressable"
              aria-pressed={on}
              aria-label={`${titleOf(week, i)}, ${holds}`}
              onClick={() => setPicked((keys) => (on ? keys.filter((k) => k !== week.key) : [...keys, week.key]))}
            >
              <span className="program-copy-text">
                <strong>{titleOf(week, i)}</strong>
                <span>{holds}</span>
              </span>
              <span className={`program-copy-check${on ? ' program-copy-check--on' : ''}`}>{on && <IconCheck size={16} />}</span>
            </button>
          );
        })}
      </div>
      {replaces && <p className="program-copy-note">Replaces what those weeks have now.</p>}
      <Button
        variant="primary"
        fullWidth
        disabled={picked.length === 0}
        onClick={() => {
          onClose();
          onDuplicate(picked);
        }}
      >
        {picked.length === 0 ? 'Duplicate' : `${replaces ? 'Replace' : 'Duplicate into'} ${count(picked.length, 'week')}`}
      </Button>
    </Modal>
  );
}

export function MoveToWeek({ draft, row, onPick, onClose }) {
  return (
    <Modal title="Move to another week" onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label="Move to another week">
        {draft.weeks.map((week, i) => (
          <MenuRow
            key={week.key}
            label={titleOf(week, i)}
            checked={week.rows.includes(row)}
            onClick={() => {
              onClose();
              onPick(week.key);
            }}
          />
        ))}
      </div>
    </Modal>
  );
}

// `choices`: routineChoices.js, without this one.
export function ReplaceRoutine({ name, choices, losesTargets, onPick, onClose }) {
  return (
    <Modal title={`Replace ${name}`} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      {losesTargets && <p className="program-copy-note">Its own targets are removed.</p>}
      <RoutinePickList
        choices={choices}
        copies
        onSelect={(routine) => {
          onClose();
          onPick(routine);
        }}
      />
    </Modal>
  );
}

/** Save with weeks still empty. They aren't kept, so the length somebody chose would be lost without a word. */
export function EmptyWeeks({ empties, filled, duplicate, onDuplicate, onSave, onClose }) {
  const last = empties[empties.length - 1];
  const inARow = last - empties[0] === empties.length - 1;
  const which = inARow ? weeksFromTo(empties[0], last).replace('w', 'W') : `${empties.length} weeks`;
  const title = `${which} ${empties.length === 1 ? 'is' : 'are'} empty`;
  const pick = (action) => () => {
    onClose();
    action();
  };
  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label={title}>
        {duplicate && <MenuRow label={duplicate} hint="You can still change each week." onClick={pick(onDuplicate)} />}
        <MenuRow label={`Save as ${count(filled, 'week')}`} hint={empties.length === 1 ? 'Leaves the empty one out.' : 'Leaves the empty ones out.'} onClick={pick(onSave)} />
      </div>
    </Modal>
  );
}
