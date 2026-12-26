// The sheet behind History's "What the record badges mean" line (HistoryTab's RecordLegend), shown by
// ChartHelp. It opens in place, like every explanation in the app, and keeps the handbook one tap further
// away through `more`.
//
// The badge names come from the record specs (exerciseMetrics.js's `pr.badgeLabel`), the same
// words the badges themselves are named by, so the two cannot disagree. Each sentence restates
// the handbook's History section (HelpTab.jsx, "Records look the same everywhere" and the paragraph
// above it); user-facing-help.md lists the rules both depend on, so a change to one is a change to
// both.
//
// Each badge's line carries its glyph, drawn beside its name (Duet loop 6): this sheet is where a shape
// gets its name.
import { prSpec } from '../trends/exerciseMetrics';
import { LONGEST_TIME_BADGE_LABEL } from '../shared/PrBadge';

const est1rm = prSpec('est1rm').badgeLabel;
const heaviest = prSpec('heaviest').badgeLabel;
const distance = prSpec('longestDistance').badgeLabel;
const pace = prSpec('bestPace').badgeLabel;
const volume = prSpec('sessionVolume').badgeLabel;

export const RECORD_BADGES_HELP = {
  // What the line says. It must not contain another History control's name: Playwright matches names as
  // substrings.
  label: 'What the record badges mean',
  title: 'Record badges',
  lines: [
    'A badge marks the set that beat your previous best for that exercise. Matching your best again is not marked a second time.',
    { glyph: 'heaviest', name: heaviest, text: `the heaviest weight you have lifted on that exercise.` },
    { glyph: 'est1rm', name: est1rm, text: `your best single effort on a lift, as an estimated 1RM. On a bodyweight exercise the same trophy means the most reps, and on an assisted machine the least help.` },
    { glyph: 'longestTime', name: LONGEST_TIME_BADGE_LABEL, text: `your longest single hold on a Time exercise. It is that exercise's best single effort, so it takes the place of ${est1rm}.` },
    { glyph: 'longestDistance', name: distance, text: `the farthest you have gone in one set of cardio you log with a distance.` },
    { glyph: 'bestPace', name: pace, text: `your fastest such set of at least 1 mile, 1 kilometer or 500 meters. On a bike or elliptical it is your best speed.` },
    { glyph: 'sessionVolume', name: volume, text: `the most volume in one workout. It sits beside the exercise name rather than on one set, because no single set is the answer.` },
    'The same badges mark a record on the Log tab while you are still lifting, and here afterwards.',
  ],
  more: { label: 'More about History in the Help page', to: '/app/help#history' },
};
