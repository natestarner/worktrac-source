import { Fragment } from 'react';

// A person's name where it may have to wrap. An email address used as a name has nowhere to break, so it ran out
// of its row or broke in the middle of a word: here it may break after a dot and before the @. The element around it
// still needs `overflow-wrap: anywhere` for a single word wider than the row.
export default function LongName({ name }) {
  return (name || ' ').match(/@?[^.@]*\.?/g).filter(Boolean).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}
