// How many of a wrapping row's pills fit in `rows` rows, keeping room after the last one for the button
// that shows the rest. Worked out from the pills' own widths, so nothing has to be drawn twice to ask.
// Every pill when they all fit; also when nothing has been measured (`available` 0, as in jsdom).
export function pillsThatFit(widths, { available, gap, rows, moreWidth }) {
  if (!available || rowsUsed(widths, available, gap) <= rows) return widths.length;
  for (let count = widths.length - 1; count > 1; count -= 1) {
    if (rowsUsed([...widths.slice(0, count), moreWidth], available, gap) <= rows) return count;
  }
  return 1;
}

function rowsUsed(widths, available, gap) {
  let rows = 1;
  let used = 0;
  for (const width of widths) {
    // A sliver of slack, for adding up fractions only. The browser places pills to 1/64 of a pixel, and with
    // half a pixel here two pills it wrapped still counted as one row.
    if (used > 0 && used + gap + width > available + 0.02) {
      rows += 1;
      used = width;
    } else {
      used += (used > 0 ? gap : 0) + width;
    }
  }
  return rows;
}
