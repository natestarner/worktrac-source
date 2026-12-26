import Modal from './Modal';
import { IconArrowUpDown, IconCheck } from './icons';

// How a list is sorted, the same on every list that can be: a round button at the end of its search row,
// and the sheet it opens (Routines, then PRs: Nate, 2026-12-26). The button is an icon alone, so its name
// says the sort in use ("Sort: Most recent").
export function SortButton({ label, onClick }) {
  return (
    <button type="button" className="tool-button pressable" onClick={onClick} aria-haspopup="dialog" aria-label={`Sort: ${label}`}>
      <IconArrowUpDown size={18} aria-hidden="true" />
    </button>
  );
}

// `options` are { value, label }. `children` go under the choices (Routines' Reorder routines).
export default function SortSheet({ title, options, value, onChange, onClose, children }) {
  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label={title}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="routine-menu-item routine-menu-item--choice pressable"
            aria-pressed={value === option.value}
            onClick={() => {
              onChange(option.value);
              onClose();
            }}
          >
            <span>{option.label}</span>
            {/* A check on the right, as a sort sheet shows one; aria-pressed says it to a screen
                reader (Duet, round 1: no "Selected" line). */}
            {value === option.value && <IconCheck size={18} className="routine-menu-check" />}
          </button>
        ))}
        {children}
      </div>
    </Modal>
  );
}
