import { paceRecordName } from '../../utils/distance';
import { IconTrophy, IconChevronsUp, IconGauge, IconLayers, IconClock, IconRoute } from './icons';
import { prSpec, SET_PR_TYPES, SESSION_PR_TYPES } from '../trends/exerciseMetrics';

// The one badge for "this took a record", used by History's set pills, History's exercise entry
// headers and the celebration overlay. One component so a top-weight record cannot look like one
// thing on History and another in the overlay.
//
// ## The GLYPH carries the meaning. There is exactly one record colour.
//
// Each record type gets its own glyph and its own accessible label, and those are the ONLY things
// that distinguish the types. There were three --color-pr-<tone>-* trios here, and they earned
// their removal twice over: measured mutual separation between the three text tones was
// 1.05:1 - 1.43:1 (one colour to a red-green colour-blind reader, or to anyone glancing at a phone
// in a bright gym), and each of them sat on top of an ALERT fill -- the est.-1RM tint was CIEDE2000
// 2.21 from --color-danger-bg, below the just-noticeable-difference threshold. A personal record
// was being drawn in the error colour. See index.css's --color-record-* block for the derivation.
//
// So: don't reintroduce a per-type tint. If two record types need to be told apart, that is a
// glyph problem or a label problem. The acceptance test is unchanged -- view History in greyscale
// and confirm the types are still tellable apart. A hold's record is still the est.-1RM measure
// (seconds), drawn with the clock rather than the trophy, so greyscale can tell it from an
// estimated 1RM. That clock is not a fourth celebrated measure.
//
// ## Naming
//
// The label keeps the words "personal record" in it, with the type appended. ~40 e2e assertions
// and parity-pr-record.spec.ts select on the existing phrasing, so APPENDING preserves every one
// of them where a rewrite would break them all. Note parity-pr-record.spec.ts's standing warning
// that getByLabel('Record') needs { exact: true } against these.

// The shapes, by GLYPH key. Each record TYPE draws its own glyph, with one exception: an est.-1RM
// record on a hold is drawn as `longestTime`. Its type stays est1rm -- that is the measure
// comparableValue ranks in seconds -- but History's key defines the trophy as an estimated 1RM,
// so a plank's record wearing it would make the key wrong about the badge. The clock is how the
// record is DRAWN, not a fourth celebrated measure. Not IconTimer: that stopwatch is the session
// bar's rest readout.
const GLYPHS = {
  est1rm: IconTrophy,
  longestTime: IconClock,
  heaviest: IconChevronsUp,
  longestDistance: IconRoute,
  bestPace: IconGauge,
  sessionVolume: IconLayers,
};

// The words for a hold's record. The key, the "?" sheet and the badge's own name all read this,
// so one of them cannot say "Longest time" while another says "Longest hold".
export const LONGEST_TIME_BADGE_LABEL = 'Longest time';

// Which glyph a record is drawn with. Pass the set wherever it is known: without it a hold's
// record falls back to the trophy. An unknown type falls back to the trophy too, rather than
// throwing, the same rule metricSpec exists for: a persisted UI slice or a restored cache can name
// a measure this build does not know.
export function recordGlyph(type, set) {
  if (type === 'est1rm' && set?.durationSeconds != null) return 'longestTime';
  return GLYPHS[type] ? type : 'est1rm';
}

// History's key: one entry per SHAPE, in the order the records are listed everywhere else, with
// Longest time beside Est. 1RM because on a hold it is that record.
export function recordLegendEntries() {
  const entry = (glyph, label) => ({ glyph, label });
  const entries = [];
  for (const type of SET_PR_TYPES) {
    entries.push(entry(type, prSpec(type)?.badgeLabel));
    if (type === 'est1rm') entries.push(entry('longestTime', LONGEST_TIME_BADGE_LABEL));
  }
  for (const type of SESSION_PR_TYPES) entries.push(entry(type, prSpec(type)?.badgeLabel));
  return entries;
}

// The key's accessible name. Its names are aria-hidden (Playwright matches names as substrings,
// and a visible "Top weight" in the key would inflate every record count on this tab), so this
// sentence is what a screen reader hears, and it has to name every shape the key shows.
export const RECORD_LEGEND_LABEL =
  'What the record badges mean: a double chevron is a top weight record, a trophy is an estimated 1RM record, a clock is a longest time record, a winding route is a longest distance record, a gauge is a best pace record, and stacked layers is a record for volume in one workout.';

// ⚠️ What to CALL the est.-1RM record for a given set, which is not always "Est. 1RM".
//
// comparableValue substitutes a rep count at weight 0 and seconds for a hold, so that name is
// wrong for a pull-up and wrong for a plank. .claude/rules/trends.md is explicit: name all three
// cases, or name none. These are the words the records table already uses.
//
// One derivation, two consumers -- the celebration overlay's row label and History's accessible
// name. They must agree: the same record cannot be "Longest time" in the overlay and "est. 1rm"
// on the History row it produced.
export function est1rmLabelForSet(set) {
  if (set?.durationSeconds != null) return LONGEST_TIME_BADGE_LABEL;
  if (Number(set?.weight) === 0) return 'Most reps';
  return 'Est. 1RM';
}

// What a record is called on this set. The est.-1RM record's name follows the set, and a pace record's
// follows the exercise: `distanceStyle` 'speed' (a bike, an elliptical) says "Best speed". One name for
// the overlay, the badges and the PR hint.
export function recordNameForSet(type, set, distanceStyle) {
  if (type === 'est1rm' && set) return est1rmLabelForSet(set);
  if (type === 'bestPace') return paceRecordName(distanceStyle);
  return prSpec(type)?.badgeLabel;
}

// "personal record: top weight" -- see the naming note above.
//
// `set` is optional but should be passed wherever it is known: without it the est.-1RM record
// falls back to the spec's generic name, which is the costume problem above.
export function prBadgeLabel(types, set, distanceStyle) {
  const names = (types || [])
    .map((t) => recordNameForSet(t, set, distanceStyle))
    .filter(Boolean);
  if (names.length === 0) return 'personal record';
  return 'personal record: ' + names.join(', ').toLowerCase();
}

// The same name, sentence-cased for a `title` tooltip. Two call sites render this badge with a
// hover title (History's set pills and the Log screen's set rows) and they must not each own a
// copy of the capitalisation, or one of them drifts.
export function prBadgeTitle(types, set, distanceStyle) {
  const label = prBadgeLabel(types, set, distanceStyle);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// The hover title for a badge that leads an exercise's NAME rather than sitting in a set pill
// (History's and This workout' entry headers). There is no number beside it to say what it
// marks, so a session-wide record says so: "Personal record: most volume in one workout". Without a
// title the glyph meant nothing on hover (1.6 test pass); the accessible label was already there.
export function prEntryBadgeTitle(type) {
  const spec = prSpec(type);
  if (spec?.scope === 'session' && spec.badgeLabel) {
    return `Personal record: most ${spec.badgeLabel.toLowerCase()} in one workout`;
  }
  return prBadgeTitle([type]);
}

// A single type's badge. `size` matches the surrounding text's optical weight; History's set pills
// pass 12 and the overlay passes 14 with a label.
//
// ⚠️ `label` OVERRIDES the spec's name, and it exists for one reason: the est.-1RM measure is a
// rep count at weight 0 and seconds for a hold, so labelling a pull-up record "Est. 1RM" is the
// "rep count wearing a costume" mistake .claude/rules/trends.md exists to prevent -- and that rule
// is explicit that you name all three cases or none. Only the caller knows which case a given set
// is (it already splits three ways to build the caption), so the caller supplies the word.
//
// `pill` draws the background/border independently of `showLabel`, for a spot that has no number
// beside the glyph to give it context (an entry header, not a set) but also no room for the word
// -- History's and Session-exercises' entry-header badges. It defaults to `showLabel` so every
// pre-existing caller (a transparent glyph inside a set pill already carrying the tint, or the
// overlay's icon+word badge) is unchanged.
//
// `set` picks the glyph (a hold's record is the clock). `glyph` names one outright, for the key,
// which draws a shape with no set behind it. `data-glyph` says which was drawn, so a test can ask
// without knowing what the SVG is made of.
export default function PrBadge({ type, size = 12, showLabel = false, pill = showLabel, label, set, glyph }) {
  const glyphKey = glyph ?? recordGlyph(type, set);
  const Glyph = GLYPHS[glyphKey];
  const spec = prSpec(type);
  const text = label ?? spec?.badgeLabel;
  return (
    <span
      data-glyph={glyphKey}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: showLabel ? 'var(--space-1)' : 0,
        color: 'var(--color-record-text)',
        background: pill ? 'var(--color-record-bg)' : 'transparent',
        border: pill ? '1px solid var(--color-record-border)' : 'none',
        borderRadius: 'var(--radius-full)',
        padding: pill ? 'var(--space-1) var(--space-2)' : 0,
        fontSize: 'var(--text-2xs)',
        fontWeight: 'var(--weight-bold)',
        lineHeight: 1,
      }}
    >
      <Glyph size={size} />
      {showLabel && text}
    </span>
  );
}
