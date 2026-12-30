const sweep = {
  background: 'linear-gradient(100deg, var(--skeleton-base) 30%, var(--skeleton-highlight) 50%, var(--skeleton-base) 70%)',
  backgroundSize: '200% 100%',
  animation: 'shimmer 1.6s ease-in-out infinite',
};

// A placeholder block shaped like the content that will eventually occupy this space,
// with a shimmering sweep to read as "loading" rather than "empty". Compose these into
// view-specific shapes (a card outline, a row, a chip) instead of a single generic spinner
// -- keeps layout stable and gives a rough preview of what's coming.
//
// `text` makes it as big as those words would be, in the font and the place it is put, so what replaces it
// doesn't move anything. The words are drawn by CSS (index.css, .skeleton-text), so no test or screen reader
// finds "No sets yet" while the answer is still on its way.
export default function Skeleton({ width = '100%', height = 14, radius = 6, style, text }) {
  if (text) return <span aria-hidden="true" className="skeleton-text" data-text={text} style={{ ...sweep, borderRadius: radius, ...style }} />;
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'block',
        width,
        maxWidth: '100%',
        height,
        borderRadius: radius,
        ...sweep,
        ...style,
      }}
    />
  );
}
