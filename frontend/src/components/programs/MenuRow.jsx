import { IconCheck, IconChevronRight } from '../shared/icons';

// A row of a program's sheets, drawn as the routine menu's (RoutineMenuSheet.jsx). `opens`: it goes to another page or
// sheet.
export default function MenuRow({ icon: RowIcon, label, hint, onClick, disabled, title, style, danger = false, checked = null, opens = false }) {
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
        {RowIcon && <RowIcon size={18} />}
        {label}
        {checked && <IconCheck size={18} />}
        {opens && <IconChevronRight size={18} />}
      </span>
      {(disabled && title ? title : hint) && <small>{disabled && title ? title : hint}</small>}
    </button>
  );
}
