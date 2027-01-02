import { useState } from 'react';
import { COOLDOWN, SUPERSET_OR_CIRCUIT, WARMUP } from '../../utils/timedSteps';
import Modal from '../shared/Modal';
import { IconChevronRight, IconPlus } from '../shared/icons';

// Everything a routine can have and this one doesn't, behind one quiet button at the foot (Nate, Dec 27), in the order
// it comes on the page. Once used, a thing shows on the page and leaves this list, but for a circuit: there can always
// be another. That puts an empty one on the page (Nate, 2026-12-28).
export default function MoreOptions({ unused, tagsHint, onAddCircuit, onAddTo, onTags }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="builder-more pressable" onClick={() => setOpen(true)}>
        More options
        <IconChevronRight size={16} />
      </button>
      {open && (
        <Modal align="bottom" width={480} title="More options" initialFocus="dialog" onClose={() => setOpen(false)}>
          <div className="builder-more-list">
            {unused.warmup && <Option title="Warm-up" hint="Once, before the workout" onClick={() => onAddTo(WARMUP)} />}
            {unused.circuit && (
              <Option
                title={SUPERSET_OR_CIRCUIT}
                hint="Repeat two or more exercises in a row"
                onClick={() => {
                  setOpen(false);
                  onAddCircuit();
                }}
              />
            )}
            {unused.cooldown && <Option title="Cool-down" hint="Once, after the workout" onClick={() => onAddTo(COOLDOWN)} />}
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
