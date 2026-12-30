// How tall a History workout block will be before it is drawn.
//
// The blocks carry `content-visibility: auto` (index.css's .history-block), so one that has never
// been drawn takes its size from this estimate (HistoryTab's `containIntrinsicSize`). When it is
// drawn, it swaps the estimate for its real height. Chrome anchors the scroll through that; Safari
// has no scroll anchoring, so everything below the block moves on screen. Scrolling back up a
// History in WebKit, the old estimate (80px + 72px per exercise, which ignored how many sets an
// exercise has and whether it carries a note) moved the page 12-14 times in 3,600px of scrolling,
// up to 120px at once.
//
// Fitted in WebKit at iPhone 15 width against blocks forced to draw (2026-12-21): 65px per exercise (51.5
// then; its 36px picture added 13.5, measured in Chromium 2026-12-26), 31.5px per row of set pills, 18px
// per line of note (at most two; it is clamped) plus its 6px gap, and 28.5px for a line of tags. The note's per-line step is the 2026-11-21 fit's: the seed holds only
// one-line notes. The head and the group labels were re-measured in Chromium 2026-12-23, when each card
// took its date as its title; their line heights are fixed in px, so the two engines should agree.

const BLOCK_PX = 72;
const ENTRY_PX = 65;
const PILL_ROW_PX = 31.5;
const LINE_PX = 18;
const LINE_GAP_PX = 6;
const TAG_LINE_PX = 28.5;
// The first group's label (the routine's name), and each later one ("Also in this workout"), which has a
// rule above it in place of the exercise rule it follows.
export const GROUP_LABEL_PX = 32;
export const NEXT_LABEL_PX = 34;
// The second line of a routine's label, naming the program it was done in.
export const PROGRAM_LINE_PX = 20;
// A typical set pill ("120lb×5") and the 6px gap after it.
const PILL_SLOT_PX = 78;
// The average width of a character in the 12px italic note.
const NOTE_CHAR_PX = 6.5;

// The width an iPhone gives a row of set pills: the estimate's width until one has been measured.
export const DEFAULT_ROW_WIDTH = 255;

export function pillsPerRow(rowWidth) {
  return Math.max(1, Math.floor((rowWidth + 6) / PILL_SLOT_PX));
}

// `entries` are a workout's exercises as History holds them ({ sets, note }); `hasTags(entry)`
// says whether an exercise shows a line of tags (one line, like a short note); `labels` is how many of
// the workout's groups carry a label (routineRuns.js#groupByRoutine), and `programs` how
// many of those name a program.
export function estimatedSessionBlockHeight(
  entries,
  rowWidth = DEFAULT_ROW_WIDTH,
  hasTags = () => false,
  labels = 0,
  programs = 0,
) {
  const perRow = pillsPerRow(rowWidth);
  const charsPerLine = Math.max(1, Math.floor(rowWidth / NOTE_CHAR_PX));
  let height = BLOCK_PX + (labels > 0 ? GROUP_LABEL_PX + (labels - 1) * NEXT_LABEL_PX : 0) + programs * PROGRAM_LINE_PX;
  for (const entry of entries) {
    height += ENTRY_PX + PILL_ROW_PX * Math.ceil((entry.sets?.length || 0) / perRow);
    if (entry.note && !entry.again) height += LINE_GAP_PX + LINE_PX * Math.min(2, Math.ceil(entry.note.length / charsPerLine));
    if (hasTags(entry)) height += TAG_LINE_PX;
  }
  return Math.round(height);
}
