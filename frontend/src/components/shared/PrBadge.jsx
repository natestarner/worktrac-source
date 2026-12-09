import { IconTrophy, IconChevronsUp, IconLayers, IconClock } from './icons';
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

const GLYPHS = {
  est1rm: IconTrophy,
  heaviest: IconChevronsUp,
  sessionVolume: IconLayers,
};

// The words for a hold's record. The legend, the "?" sheet and the badge all read this, so one
// of them cannot say "Longest hold" while another says "Longest time".
export const LONGEST_TIME_BADGE_LABEL = 'Longest time';

// Falls back to the est.-1RM glyph rather than throwing, the same rule metricSpec exists for: a
// persisted UI slice or a restored cache can name a measure this build does not know.
//
// A hold stays type `est1rm` -- that is the measure comparableValue already ranks in seconds.
// The clock is only how that record is drawn. Without `set`, the trophy stands, which is also
// what a bodyweight rep record uses.
export function prBadgeGlyph(type, set) {
  if (type === 'est1rm' && set?.durationSeconds != null) return IconClock;
  return GLYPHS[type] || IconTrophy;
}

// History's key. Longest time is inserted beside Est. 1RM because it is that measure on a hold,
// not a separate score. The one-second set exists only to pick the clock; nothing renders it.
export function recordLegendEntries() {
  const entries = SET_PR_TYPES.map((type) => ({
    key: type,
    type,
    label: prSpec(type)?.badgeLabel,
  }));
  const estAt = entries.findIndex((entry) => entry.key === 'est1rm');
  entries.splice(estAt + 1, 0, {
    key: 'longestTime',
    type: 'est1rm',
    label: LONGEST_TIME_BADGE_LABEL,
    set: { durationSeconds: 1 },
  });
  for (const type of SESSION_PR_TYPES) {
    entries.push({ key: type, type, label: prSpec(type)?.badgeLabel });
  }
  return entries;
}

// The key's accessible name. The row of glyphs is aria-hidden (Playwright matches names as
// substrings, and a visible "Top weight" in the key would inflate every record count), so this
// sentence is what a screen reader hears. It has to name the clock or the key still says the
// trophy is the only single-effort record.
export const RECORD_LEGEND_LABEL =
  'What the record badges mean: a double chevron is a top weight record, a trophy is an estimated 1RM record, a clock is a longest time record, and stacked layers is a session volume record.';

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

// "personal record: top weight" -- see the naming note above.
//
// `set` is optional but should be passed wherever it is known: without it the est.-1RM record
// falls back to the spec's generic name, which is the costume problem above.
export function prBadgeLabel(types, set) {
  const names = (types || [])
    .map((t) => (t === 'est1rm' && set ? est1rmLabelForSet(set) : prSpec(t)?.badgeLabel))
    .filter(Boolean);
  if (names.length === 0) return 'personal record';
  return 'personal record: ' + names.join(', ').toLowerCase();
}

// The same name, sentence-cased for a `title` tooltip. Two call sites render this badge with a
// hover title (History's set pills and the Log screen's set rows) and they must not each own a
// copy of the capitalisation, or one of them drifts.
export function prBadgeTitle(types, set) {
  const label = prBadgeLabel(types, set);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// The hover title for a badge that leads an exercise's NAME rather than sitting in a set pill
// (History's and Session exercises' entry headers). There is no number beside it to say what it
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
export default function PrBadge({ type, size = 12, showLabel = false, pill = showLabel, label, set }) {
  const Glyph = prBadgeGlyph(type, set);
  const spec = prSpec(type);
  const text = label ?? spec?.badgeLabel;
  return (
    <span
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
