// The small picture at the end of a routine's row: a column for each week (or month), a mark for each time. Decoration,
// since the row says how many times and when.

const WIDTH = 92;
const HEIGHT = 44;
const GAP = 2;

export default function WeekMarks({ marks }) {
  const most = Math.max(1, ...marks);
  const column = WIDTH / marks.length;
  const width = Math.min(column * 0.78, 13);
  const height = Math.min(12, (HEIGHT - 4) / most - GAP);
  // Stacked from a shared floor, and the whole of it centered on the row.
  const floor = (HEIGHT + most * (height + GAP) - GAP) / 2;
  return (
    <svg className="sparkline week-marks" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      {marks.map((times, i) => {
        const x = i * column + (column - width) / 2;
        const now = i === marks.length - 1 ? 'is-now' : undefined;
        if (!times) return <rect key={i} className="is-none" x={x} y={floor - 2} width={width} height={2} rx={1} />;
        return Array.from({ length: times }, (_, n) => (
          <rect
            key={`${i} ${n}`}
            className={now}
            x={x}
            y={floor - (n + 1) * (height + GAP) + GAP}
            width={width}
            height={height}
            rx={Math.min(2.5, height / 3)}
          />
        ));
      })}
    </svg>
  );
}
