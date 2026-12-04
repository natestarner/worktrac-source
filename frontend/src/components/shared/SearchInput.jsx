import { useRef } from 'react';
import Input from './Input';
import IconButton from './IconButton';
import { IconClose } from './icons';

// A search field with its clear X: the `Input` primitive, and an `IconButton` (the same X every
// dialog closes with) at its right end while there is something to clear. The one search field,
// for the Log tab's exercise search, the routine builder's add screen, and History's and PRs'
// filter (2026-12-04; History's X was its own inline-styled button, and the other two had none).
//
// The X never takes focus from the field. A tap on it while the keyboard is up leaves the field
// focused, so the keyboard stays and the next search can be typed at once; a tap while the keyboard
// is down clears without bringing it back (the Search key put it away on purpose). preventDefault on
// mousedown is what keeps the focus where it was: on a touch screen too, since the tap's emulated
// mousedown is what would move it. Reached by Tab instead, the X does hold focus, and it is about to
// disappear, so focus goes back to the field rather than to the page.
//
// Everything but `onClear` and `ref` goes to the `<input>`, `className` and `style` included, so a
// caller with a field of its own look keeps it. `ref` reaches the `<input>` (React 19).
export default function SearchInput({ value, onClear, ref, ...rest }) {
  const fieldRef = useRef(null);

  function setFieldRef(node) {
    fieldRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }

  function handleClear(event) {
    const heldFocus = document.activeElement === event.currentTarget;
    onClear();
    if (heldFocus) fieldRef.current?.focus();
  }

  return (
    <div className="search-input">
      <Input ref={setFieldRef} value={value} {...rest} />
      {value && (
        <IconButton
          icon={IconClose}
          label="Clear search"
          className="search-input-clear"
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleClear}
        />
      )}
    </div>
  );
}
