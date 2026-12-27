// Grid maths for ConsistencyHeatmap, kept out of the component so the day alignment and the
// intensity thresholds can be unit tested without rendering.

import { localeFormat } from '../../utils/datetime';

export const HEATMAP_WEEKS = 26;
export const DAYS_PER_WEEK = 7;

// Intensity by sets logged that day (or minutes, below). Fixed thresholds rather than quantiles of the person's own
// history: a quantile scale silently redefines what "dark" means every time the data shifts, so
// two people (or the same person across months) can't be compared. At household scale a plain
// "how many sets was that" reading is what someone actually wants.
const LEVEL_THRESHOLDS = [5, 12, 20]; // <=5 -> 1, <=12 -> 2, <=20 -> 3, else 4

// The same four steps by MINUTES of active time (time recorded on sets: holds, carries, cardio;
// never how long the workout was open or rest). A day takes whichever of the two is darker, so a
// 40-minute run -- one set -- is a dark square rather than the lightest one (Nate, 2026-12-04).
// Recorded time is all work, so 30 minutes of it is already a big day, the way 20+ sets is.
const MINUTE_THRESHOLDS = [10, 20, 30]; // <=10 -> 1, <=20 -> 2, <=30 -> 3, else 4

function stepFor(value, thresholds) {
  if (!(value > 0)) return 0;
  for (let i = 0; i < thresholds.length; i += 1) {
    if (value <= thresholds[i]) return i + 1;
  }
  return thresholds.length + 1;
}

// `activeSeconds` is absent on a day from a server older than it (an installed app's cached
// overview); that day shades by sets alone, as it always did.
export function intensityLevel(setCount, activeSeconds = 0) {
  return Math.max(stepFor(setCount, LEVEL_THRESHOLDS), stepFor((activeSeconds || 0) / 60, MINUTE_THRESHOLDS));
}

function toKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Monday of the week containing `date`. The backend buckets weeks on Monday
// (StatsService uses DayOfWeek.MONDAY), so the grid's rows have to start there too or the
// heatmap and the weekly bar charts would disagree about which days belong to which week.
export function mondayOf(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (monday.getDay() + 6) % 7; // Sunday(0) is 6 days into a Monday-start week
  monday.setDate(monday.getDate() - offset);
  return monday;
}

// 26 columns x 7 rows ending with the current week, as a flat column-major list. Cells after today
// are `future: true` -- the rest of this week exists in the grid but hasn't happened yet, and
// painting it as "no workout" would read as a miss.
//
// workoutDays is the backend's list of active days only, so every blank square is filled in here.
export function buildGrid(workoutDays, today = new Date()) {
  const byDate = new Map((workoutDays || []).map((d) => [d.date, d]));
  const todayKey = toKey(today);
  const start = mondayOf(today);
  start.setDate(start.getDate() - (HEATMAP_WEEKS - 1) * DAYS_PER_WEEK);

  const cells = [];
  for (let week = 0; week < HEATMAP_WEEKS; week += 1) {
    for (let day = 0; day < DAYS_PER_WEEK; day += 1) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      date.setDate(date.getDate() + week * DAYS_PER_WEEK + day);
      const key = toKey(date);
      const entry = byDate.get(key);
      cells.push({
        key,
        date,
        week,
        day,
        future: key > todayKey,
        sessionCount: entry?.sessionCount ?? 0,
        setCount: entry?.setCount ?? 0,
        activeSeconds: entry?.activeSeconds ?? 0,
        // A workout of nothing but warm-ups has no sets to count, and is still not a rest day.
        level: Math.max(entry?.sessionCount ? 1 : 0, intensityLevel(entry?.setCount ?? 0, entry?.activeSeconds ?? 0)),
      });
    }
  }
  return cells;
}

// How many columns a month label needs to itself. A label is ~16px of 9px text and a column is
// 13px, so two columns clear it and one does not.
const MIN_LABEL_COLUMNS = 2;

// One label per column that starts a new month, for the strip above the grid. Columns that don't
// begin a month get an empty string so the label row stays column-aligned with the grid.
//
// Column 0 always opens a "new" month, so whenever the 26-week window starts in a month's last
// days the first two columns were labelled back to back ("Mar" then "Apr") and drew on top of each
// other. When two labels land closer than MIN_LABEL_COLUMNS, the EARLIER one is dropped: in
// practice that is only ever the leading partial month, a few days of which are on the grid, and
// the month that has the next four columns is the one worth naming.
export function monthLabels(cells) {
  const labels = new Array(HEATMAP_WEEKS).fill('');
  let lastMonth = null;
  let lastLabelled = null;
  for (let week = 0; week < HEATMAP_WEEKS; week += 1) {
    const firstOfColumn = cells[week * DAYS_PER_WEEK];
    if (!firstOfColumn) continue;
    const month = firstOfColumn.date.getMonth();
    if (month !== lastMonth) {
      if (lastLabelled !== null && week - lastLabelled < MIN_LABEL_COLUMNS) labels[lastLabelled] = '';
      labels[week] = localeFormat(firstOfColumn.date, { month: 'short' });
      lastMonth = month;
      lastLabelled = week;
    }
  }
  return labels;
}

// The first week column whose month label can be drawn whole at this scroll position.
//
// On a phone the 26 weeks overflow the card, so the grid scrolls sideways and opens scrolled to
// today, and the weekday column (Mon/Wed/Fri) is pinned over its left edge with an opaque
// background. A month label is drawn from its column's left edge, so the label of a column that
// has slid under the weekday column was cut to its last letters ("ul" for Jul). Any label left of
// the column returned here is hidden instead: a whole label or none, never a fragment.
//
// Column i starts at labelsGap + i * (cellSize + gap) past the weekday column's own width, and
// the visible area past that column starts at scrollLeft -- so column i is clear when
// labelsGap + i * (cellSize + gap) >= scrollLeft.
export function firstClearLabelColumn(scrollLeft, cellSize, gap, labelsGap) {
  if (!(scrollLeft > labelsGap)) return 0;
  return Math.ceil((scrollLeft - labelsGap) / (cellSize + gap));
}
