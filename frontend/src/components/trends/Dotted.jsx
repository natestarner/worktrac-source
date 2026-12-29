import { Fragment } from 'react';

// "4 sets · best 100.5 lb × 11": a few facts on one line. Where they don't all fit, the line breaks after a dot, never
// inside a fact ("best 1,299 lb ×" over "15"). `parts` are text or elements; empty ones are left out.
export default function Dotted({ parts }) {
  const said = parts.filter(Boolean);
  return said.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className="unbroken">
        {part}
        {i < said.length - 1 && <> &middot;</>}
      </span>
    </Fragment>
  ));
}
