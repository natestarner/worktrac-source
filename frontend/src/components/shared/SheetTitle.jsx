import { useState } from 'react';
import { IconPencil } from './icons';
import Input from './Input';

// A sheet's own title is what is renamed, in its place (Nate, Dec 27), with a pencil beside it: a circuit's
// (CircuitSheet.jsx) and a program's week's (ProgramBuilder.jsx). Emptied, it goes back to the name Huddle gives
// it. `value` is the name they gave it, '' for none; `onRename` gets null for none.
export default function SheetTitle({ id, title, value, placeholder, maxLength, onRename }) {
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
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => onRename(e.target.value || null)}
        // To the sheet itself, as when it opened: no ring around the new name, and Tab goes on from here.
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.closest('[role="dialog"]').focus()}
        onBlur={() => {
          onRename(value.trim() || null);
          setRenaming(false);
        }}
      />
    </>
  );
}
