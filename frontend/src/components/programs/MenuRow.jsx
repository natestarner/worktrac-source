import { IconCheck, IconChevronRight } from '../shared/icons';

// `opens`: it goes to another page.
export default function MenuRow({ label, hint, onClick, disabled, title, style, danger = false, checked = null, opens = false }) {
  return (
    <button
      type="button"
      className={`routine-menu-item pressable${danger ? ' routine-menu-item--danger' : ''}`}
      onClick={onClick}
      disabled={disabled}
      style={style}
      aria-current={checked ? 'true' : undefined}
    >
      <span className={checked ? 'program-menu-checked' : opens ? 'program-menu-opens' : undefined}>
        {label}
        {checked && <IconCheck size={18} />}
        {opens && <IconChevronRight size={18} />}
      </span>
      {(disabled && title ? title : hint) && <small>{disabled && title ? title : hint}</small>}
    </button>
  );
}
