import { useState } from 'react';
import { COOLDOWN, WARMUP } from '../../utils/timedSteps';
import Modal from '../shared/Modal';
import { IconChevronRight, IconPlus } from '../shared/icons';

// Everything a routine can have and this one doesn't, behind one quiet line under its exercises (Nate, Dec 27).
// Once used, a thing shows on the page and leaves this list; with nothing left the line goes too.
export default function MoreOptions({ timed, unused, tagsHint, onAddCircuit, onAddAfter, onAddTo, onTags }) {
  const [open, setOpen] = useState(false);
  if (!Object.values(unused).some(Boolean)) return null;
  return (
    <>
      <button type="button" className="builder-more pressable" onClick={() => setOpen(true)}>
        More options
        <IconChevronRight size={16} />
      </button>
      {open && (
        <Modal align="bottom" width={480} title="More options" initialFocus="dialog" onClose={() => setOpen(false)}>
          <div className="builder-more-list">
            {unused.circuit && timed && <Option title="Another circuit" hint="Exercises with their own rounds, rest and name" onClick={onAddCircuit} />}
            {unused.after && <Option title="Exercises after the rounds" hint="Play once, after the last round" onClick={onAddAfter} />}
            {unused.circuit && !timed && <Option title="Superset/circuit" hint="Go around two or more exercises, set by set" onClick={onAddCircuit} />}
            {unused.warmup && <Option title="Warm-up" hint="Plays once, before the workout" onClick={() => onAddTo(WARMUP)} />}
            {unused.cooldown && <Option title="Cool-down" hint="Plays once, after the workout" onClick={() => onAddTo(COOLDOWN)} />}
            {unused.tags && (
              <Option
                title="Tags"
                hint={tagsHint}
                onClick={() => {
                  setOpen(false);
                  onTags();
                }}
              />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

function Option({ title, hint, onClick }) {
  return (
    <button type="button" className="builder-more-row pressable" onClick={onClick}>
      <span>
        <strong>{title}</strong>
        <span>{hint}</span>
      </span>
      <IconPlus size={18} />
    </button>
  );
}
