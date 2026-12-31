// A line of facts, "About 8 min · Timed · 4 rounds". It breaks between facts, and the "·" goes where it breaks: each
// fact brings its own in front, and the one that starts a line stands left of the edge, cut off (.facts in index.css).
// So none hangs at the end of a line or starts one, while the text still reads "A · B" to a screen reader.
// `parts`: the facts, or one string with " · " between them.
export default function Facts({ parts }) {
  const list = (typeof parts === 'string' ? parts.split(' · ') : parts).filter(Boolean);
  return (
    <span className="facts">
      <span className="facts-line">
        {list.map((part, i) => (
          <span key={i} className="fact">
            {i > 0 && <span className="fact-dot"> · </span>}
            {part}
          </span>
        ))}
      </span>
    </span>
  );
}
