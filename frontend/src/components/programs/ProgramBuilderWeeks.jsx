import { closestCenter, useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { count, weekTitle } from '../../utils/programWords';
import ExerciseThumb from '../shared/ExerciseThumb';
import IconButton from '../shared/IconButton';
import { IconChevronDown, IconChevronRight, IconChevronUp, IconGripVertical, IconPencil, IconPlus } from '../shared/icons';

// The builder's weeks. A week is the routine builder's superset box: its name opens its sheet, "+ Add routines" is at
// its foot, and nothing else adds (Nate, 2026-12-30: "Let's stay consistent with how we add routines").

const WEEK_DROP = /^week-(.+)$/;

/** The week a drag is over, by key, or null while it is over a row: an empty or closed week has no rows. */
export function weekDrop(overId) {
  const key = WEEK_DROP.exec(overId)?.[1];
  return key == null ? null : Number(key);
}

/** What a drag is over: the row under the finger, else the week. */
export function rowOrWeek(args) {
  const y = args.pointerCoordinates?.y;
  if (y == null) return closestCenter(args);
  const under = args.droppableContainers.filter(({ id }) => {
    const rect = args.droppableRects.get(id);
    return rect && y >= rect.top && y <= rect.bottom;
  });
  const hit = under.find(({ id }) => weekDrop(id) == null) ?? under[0];
  return hit ? [{ id: hit.id }] : closestCenter(args);
}

/**
 * One week. `open`: its routines show; a closed one names them, since twelve open weeks are a very long page.
 * `onToggle` is null where it can't close.
 */
export function WeekBox({ id, week, number, names, open, canDrag, dropping, onToggle, onEdit, onAdd, children }) {
  const { setNodeRef } = useDroppable({ id: `week-${week.key}` });
  const title = weekTitle({ number, name: week.name?.trim() });
  const holds = names.length > 0 ? (open ? count(names.length, 'routine') : names.join(', ')) : canDrag ? 'Drag routines here, or add new ones.' : 'No routines yet';
  return (
    <div ref={setNodeRef} id={id} className={`routine-section routine-section--next program-week${dropping ? ' program-week--dropping' : ''}`} role="group" aria-label={`Week ${number}`}>
      <div className="routine-list">
        <div className="circuit-head circuit-head--once">
          <button type="button" className="circuit-head-text pressable" aria-label={`Edit ${title}, ${holds}`} onClick={onEdit}>
            <strong>
              <span className="circuit-head-name">{title}</span>
              <IconPencil size={14} />
            </strong>
            <span className={open ? undefined : 'program-week-names'}>{holds}</span>
          </button>
          {onToggle && <IconButton icon={open ? IconChevronUp : IconChevronDown} label={`${open ? 'Close' : 'Open'} week ${number}`} onClick={onToggle} />}
        </div>
        {open && (
          <>
            {week.note?.trim() && <p className="program-week-note">{week.note}</p>}
            {children}
            <button type="button" className="circuit-add pressable" aria-label={`Add routines to week ${number}`} onClick={onAdd}>
              <IconPlus size={16} />
              Add routines
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// One workout: the routine builder's compact row. The grip carries the drag and the arrow keys; the rest of the
// row is one button. `numbers`: what it aims for only that week, or null.
export function WorkoutRow({ row, unsaved = false, numbers, name, position, exercise, onOpen, onStep }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.key });
  return (
    <li
      ref={setNodeRef}
      className="routine-step"
      style={{ transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : transform), transition, opacity: isDragging ? 0.4 : 1 }}
    >
      <div className="routine-step-row">
        <IconButton
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          onKeyDown={(event) => {
            const dir = { ArrowUp: -1, ArrowDown: 1 }[event.key];
            if (!dir) return;
            event.preventDefault();
            onStep(dir);
          }}
          data-grip-key={row.key}
          icon={IconGripVertical}
          label={`Reorder: ${position}`}
          style={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
        />
        <button type="button" className="routine-step-open pressable" aria-label={`Details: ${position}`} onClick={onOpen}>
          <ExerciseThumb exercise={exercise} />
          <span className="routine-step-text">
            <span className="routine-step-name">{name}</span>
            {numbers && <span className="routine-step-summary program-week-names">{numbers}</span>}
            {unsaved && <span className="routine-step-summary program-week-names">Not saved yet</span>}
          </span>
          <IconChevronRight size={18} className="routine-step-chevron" />
        </button>
      </div>
    </li>
  );
}

/** The row in the hand, while it is dragged. */
export function LiftedRow({ name, exercise }) {
  return (
    <div className="routine-step routine-step--lifted">
      <span className="routine-step-grip" aria-hidden="true">
        <IconGripVertical />
      </span>
      <ExerciseThumb exercise={exercise} />
      <span className="routine-step-name">{name}</span>
    </div>
  );
}
