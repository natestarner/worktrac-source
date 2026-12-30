import { useId } from 'react';

/* Icon set.
 *
 * Path data from Lucide (https://lucide.dev), ISC License, Copyright (c) for
 * portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
 *
 * Vendored rather than depended on. We need ~14 of Lucide's 1500+ icons, the
 * frontend deliberately keeps its runtime dependency list short, and importing
 * lucide-react's barrel makes Vite pre-bundle ~1500 modules on a cold dev start.
 * Copying the paths keeps Lucide's geometry -- uniform 24x24 box, 2px stroke,
 * round caps and joins -- without any of that.
 *
 * These replace the emoji + text-glyph mix the app used before. Emoji render as
 * full-colour platform-specific art: they ignore the theme, ignore the accent
 * colour, and look different on every OS. Everything here is stroke-only and
 * inherits `currentColor`, so an icon takes the colour of whatever it sits in
 * and works in both themes for free.
 *
 * Every icon is aria-hidden. They are decoration -- the accessible name always
 * belongs to the button wrapping the icon, never to the icon itself. Several
 * e2e specs select set-row controls by their accessible name ("Edit", "Delete"),
 * so a button that loses its visible text MUST gain the equivalent aria-label.
 */

function Icon({ size = 16, children, ...rest }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', flexShrink: 0 }}
      {...rest}
    >
      {children}
    </svg>
  );
}

// Favourite toggle. Two icons rather than one filled/unfilled prop so the
// "on" state reads at a glance instead of relying on fill alone.
export const IconStar = (props) => (
  <Icon {...props}>
    <path d="M11.5 2.9a.6.6 0 0 1 1 0l2.6 5.2 5.8.9a.6.6 0 0 1 .3 1l-4.2 4 1 5.7a.6.6 0 0 1-.9.7L12 17.8l-5.1 2.6a.6.6 0 0 1-.9-.7l1-5.7-4.2-4a.6.6 0 0 1 .3-1l5.8-.9Z" />
  </Icon>
);

// Lucide "upload": a file going into Huddle (the import sheet).
export const IconUpload = (props) => (
  <Icon {...props}>
    <path d="M12 3v12" />
    <path d="m17 8-5-5-5 5" />
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
  </Icon>
);

// Lucide "share" (the box with an arrow out of the top, the phone's own share mark). A routine's page.
export const IconShare = (props) => (
  <Icon {...props}>
    <path d="M12 2v13" />
    <path d="m16 6-4-4-4 4" />
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
  </Icon>
);

// Lucide "play" (a rounded triangle). The how-to video button on the exercise strip.
export const IconPlay = (props) => (
  <Icon {...props}>
    <path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />
  </Icon>
);

// Our own, not Lucide's: "play" with Lucide's "-off" slash across it. The strip's video slot when
// the exercise has no how-to video, so the slot reads as "none" rather than as something missing.
export const IconPlayOff = (props) => (
  <Icon {...props}>
    <path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />
    <path d="M2 2l20 20" />
  </Icon>
);

// Our own, not Lucide's: the Vitruvian Man, redrawn from the stock pictogram Nate picked
// (2026-11-08) -- a SOLID figure (filled head and torso, thick limbs; both arm positions, both leg
// positions) inside a thin circle, and a square whose base sits on the circle's and whose top
// corners poke out of it. "About this exercise" (the muscles) on the exercise strip.
// ⚠️ It breaks the set's single 2px stroke on purpose: the frame is 0.8 (the original's is a
// hairline, which vanishes at 18px) and the limbs 1.7-1.8, so the figure reads first, as it does
// in the original. The circle spans the same 19 units as the star and play beside it, so the
// strip's icons stand the same height.
export const IconVitruvian = (props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="9.5" strokeWidth={0.8} />
    <path d="M3.95 5.65h16.1V21.5H3.95z" strokeWidth={0.8} strokeLinejoin="miter" />
    <circle cx="12" cy="7.3" r="1.7" fill="currentColor" stroke="none" />
    <path d="M10.1 9.3h3.8l-.15 6.3h-3.5z" fill="currentColor" stroke="none" />
    <path d="M11.2 9.9L5.2 6.4M12.8 9.9l6-3.5M4.6 10.1h3.6M15.8 10.1h3.6M11.2 15l-3.6 5.2M12.8 15l3.6 5.2" strokeWidth={1.8} />
    <path d="M11.05 15.3v5.5M12.95 15.3v5.5" strokeWidth={1.7} strokeLinecap="butt" />
  </Icon>
);

// Lucide "mic". The tip about starting a routine with Siri (never Apple's own Siri mark).
export const IconMic = (props) => (
  <Icon {...props}>
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <path d="M12 19v3" />
  </Icon>
);

// Lucide "info" (an i in a circle). "Preview exercise" beside a search result: muscles and video
// before choosing.
export const IconInfo = (props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  </Icon>
);

export const IconStarFilled = (props) => (
  <Icon fill="currentColor" {...props}>
    <path d="M11.5 2.9a.6.6 0 0 1 1 0l2.6 5.2 5.8.9a.6.6 0 0 1 .3 1l-4.2 4 1 5.7a.6.6 0 0 1-.9.7L12 17.8l-5.1 2.6a.6.6 0 0 1-.9-.7l1-5.7-4.2-4a.6.6 0 0 1 .3-1l5.8-.9Z" />
  </Icon>
);

// A standing note that persists across every session for an exercise.
export const IconPin = (props) => (
  <Icon {...props}>
    <path d="M12 17v5" />
    <path d="M9 10.8V4h6v6.8l2 2.7V17H7v-3.5Z" />
  </Icon>
);

// A note scoped to today's session: a sticky note with two lines of writing (Lucide's sticky-note,
// folded top right as page icons are, plus the lines). It was a pen, which everyone reads as
// "Edit" (1.5 test pass). The same glyph marks a note everywhere one is shown.
export const IconNote = (props) => (
  <Icon {...props}>
    <path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z" />
    <path d="M15 3v4a2 2 0 0 0 2 2h4" />
    <path d="M7 12h6" />
    <path d="M7 16h9" />
  </Icon>
);

// "Adjust this one thing": an exercise's Customize (notes, tags, setup numbers). Lucide's
// sliders-horizontal. It replaced a vertical "more" ellipsis, which reads as overflow only as
// the last icon in a row -- and Customize sits mid-row since the About strip (2026-11-08). Not a
// cog: app-wide Settings live in the account menu, and a cog here would read as those.
export const IconSliders = (props) => (
  <Icon {...props}>
    <line x1="21" x2="14" y1="4" y2="4" />
    <line x1="10" x2="3" y1="4" y2="4" />
    <line x1="21" x2="12" y1="12" y2="12" />
    <line x1="8" x2="3" y1="12" y2="12" />
    <line x1="21" x2="16" y1="20" y2="20" />
    <line x1="12" x2="3" y1="20" y2="20" />
    <line x1="14" x2="14" y1="2" y2="6" />
    <line x1="8" x2="8" y1="10" y2="14" />
    <line x1="16" x2="16" y1="18" y2="22" />
  </Icon>
);

export const IconChevronDown = (props) => (
  <Icon {...props}>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);

// The disclosure indicator: "this row leads somewhere". Its own icon rather than a rotated
// IconChevronDown so call sites don't carry a transform, and so the two read differently in a
// diff -- down is "this expands in place", right is "this navigates away".
export const IconChevronRight = (props) => (
  <Icon {...props}>
    <path d="m9 18 6-6-6-6" />
  </Icon>
);

// Paging backwards (the date picker's previous month). Its own icon for the same reason as
// IconChevronRight: no transform at the call site.
export const IconChevronLeft = (props) => (
  <Icon {...props}>
    <path d="m15 18-6-6 6-6" />
  </Icon>
);

export const IconCalendar = (props) => (
  <Icon {...props}>
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <rect width="18" height="18" x="3" y="4" rx="2" />
    <path d="M3 10h18" />
  </Icon>
);

export const IconClose = (props) => (
  <Icon {...props}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </Icon>
);

// The routine builder's circuits (two arrows chasing each other round).
export const IconRepeat = (props) => (
  <Icon {...props}>
    <path d="m17 2 4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="m7 22-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </Icon>
);

export const IconPlus = (props) => (
  <Icon {...props}>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </Icon>
);

export const IconMinus = (props) => (
  <Icon {...props}>
    <path d="M5 12h14" />
  </Icon>
);

export const IconArrowLeft = (props) => (
  <Icon {...props}>
    <path d="m12 19-7-7 7-7" />
    <path d="M19 12H5" />
  </Icon>
);

export const IconArrowRight = (props) => (
  <Icon {...props}>
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </Icon>
);

export const IconCheck = (props) => (
  <Icon {...props}>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);

export const IconPencil = (props) => (
  <Icon {...props}>
    <path d="M21.17 6.83a2.83 2.83 0 0 0-4-4L3 17v4h4Z" />
    <path d="m15 5 4 4" />
  </Icon>
);

export const IconTrash = (props) => (
  <Icon {...props}>
    <path d="M3 6h18" />
    <path d="M8 6V4h8v2" />
    <path d="M19 6l-1 14H6L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
  </Icon>
);

// Body weight, in the account menu: a bathroom scale and its dial.
export const IconScale = (props) => (
  <Icon {...props}>
    <rect x="3" y="3" width="18" height="18" rx="4" />
    <path d="M7.5 10.5a5.5 5.5 0 0 1 9 0Z" />
    <path d="m12 10.5 1.2-2.2" />
  </Icon>
);

// Export / download a file (History's "Export data"). Lucide's download.
export const IconDownload = (props) => (
  <Icon {...props}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="m7 10 5 5 5-5" />
    <path d="M12 15V3" />
  </Icon>
);

// Entering a reorder mode (Routines' "Reorder routines"). Lucide's arrow-up-down -- deliberately
// NOT the grip below, which marks the handle you drag once the mode is open.
export const IconArrowUp = (props) => (
  <Icon {...props}>
    <path d="m5 12 7-7 7 7" />
    <path d="M12 19V5" />
  </Icon>
);

export const IconArrowUpDown = (props) => (
  <Icon {...props}>
    <path d="m21 16-4 4-4-4" />
    <path d="M17 20V4" />
    <path d="m3 8 4-4 4 4" />
    <path d="M7 4v16" />
  </Icon>
);

// Drag handle for a reorderable row (routine builder). Lucide's grip-vertical: two columns
// of three dots, recognisable as "grab this" independent of any tooltip or label.
export const IconGripVertical = (props) => (
  <Icon {...props}>
    <circle cx="9" cy="5" r="1" />
    <circle cx="9" cy="12" r="1" />
    <circle cx="9" cy="19" r="1" />
    <circle cx="15" cy="5" r="1" />
    <circle cx="15" cy="12" r="1" />
    <circle cx="15" cy="19" r="1" />
  </Icon>
);

// The "?" affordance on a chart header. Lucide's circle-help: the dot is a
// separate 0-length path rather than a <circle> so it inherits the round cap
// and stays visible at 16px.
export const IconHelp = (props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
    <path d="M12 17h.01" />
  </Icon>
);

// Empty-state illustration marks. Larger and lighter-weight than the inline
// icons above -- an empty state is the one place an icon carries real size.

// History tab: an unrolled training log, not a mail inbox -- nothing here is delivered to you.
export const IconScroll = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="M15 12h-5" />
    <path d="M15 8h-5" />
    <path d="M19 17V5a2 2 0 0 0-2-2H4" />
    <path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" />
  </Icon>
);

// Routines tab: a clipboard checklist -- "a plan you follow", not the pencil used for note-taking.
export const IconClipboardList = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <rect width="8" height="4" x="8" y="2" rx="1" ry="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <path d="M12 11h4" />
    <path d="M12 16h4" />
    <path d="M8 11h.01" />
    <path d="M8 16h.01" />
  </Icon>
);

export const IconDumbbell = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="m6.5 6.5 11 11" />
    <path d="m21 21-1-1" />
    <path d="m3 3 1 1" />
    <path d="m18 22 4-4" />
    <path d="m2 6 4-4" />
    <path d="m3 10 7-7" />
    <path d="m14 21 7-7" />
  </Icon>
);

// The PR-type glyphs.
//
// est. 1RM used to share IconStarFilled with the favourite toggle -- same shape, same weight, and
// on the Log screen the two sit close enough together that they read as one control doing two
// jobs. A trophy is the record; the star stays the favourite's alone.
export const IconTrophy = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16" />
    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </Icon>
);

// Longest time: Lucide's "clock". A hold ranks on seconds through the same record as an estimated
// 1RM, but the trophy is what the History key defines as that estimate, so a time record needs
// its own shape. Not IconTimer -- that stopwatch is the rest readout in the session bar.
export const IconClock = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </Icon>
);

// The other two PR-type glyphs, beside IconTrophy above.
//
// ⚠️ These carry the DISTINCTION BETWEEN PR TYPES, on their own. There is exactly ONE record
// colour now (--color-record-*), so shape is not merely the stronger signal -- it is the only one.
// The three per-type tints that used to sit behind these were 1.05:1 - 1.43:1 apart (the same
// colour to a colour-blind reader) AND indistinguishable from the alert palette, so they were
// removed rather than re-derived; see index.css's --color-record-* block. Whatever tells a
// top-weight record from an est.-1RM record has to survive greyscale. Shape does; hue never did.
// Each is aria-hidden as usual -- the accessible name is on the wrapper.

// Top weight: a double chevron, "you went higher than you ever have". Deliberately not
// IconDumbbell, which already means "an exercise" generically (ExercisePicker's empty state), and
// deliberately not a single arrow, which is IconArrowUp-adjacent and reads as ordinary navigation.
export const IconChevronsUp = (props) => (
  <Icon {...props}>
    <path d="m17 11-5-5-5 5" />
    <path d="m17 18-5-5-5 5" />
  </Icon>
);

// Session volume: stacked layers, for the one record that is a whole session added up rather than
// a single set. The stack is the point -- it is the only celebrated measure whose glyph should not
// read as "one thing".
export const IconLayers = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
    <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
    <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
  </Icon>
);

// Longest distance: Lucide's "route", two ends and the way between them.
export const IconRoute = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <circle cx="5" cy="19" r="2.2" />
    <circle cx="19" cy="5" r="2.2" />
    <path d="M7.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h8.5" />
  </Icon>
);

// Best pace, and Best speed: a gauge, after Lucide's. Not a clock or a stopwatch: those are Longest time
// and the rest timer.
export const IconGauge = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="M3.6 18a9.5 9.5 0 1 1 16.8 0" />
    <path d="m12 14 4-5" />
    <circle cx="12" cy="14.5" r="1.2" />
  </Icon>
);

// Trends tab: the line-and-arrow "trending up" mark, not a dumbbell -- this screen is about the
// shape of the data over time, not the fact of a workout.
// Lucide "flame": weeks in a row on Trends.
export const IconFlame = (props) => (
  <Icon {...props}>
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
  </Icon>
);

// Not Lucide's: a line that hasn't moved, for a lift that has been level (WorthALook).
export const IconLevel = (props) => (
  <Icon {...props}>
    <path d="M3 12h18" />
    <circle cx="6" cy="12" r="1.6" fill="currentColor" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    <circle cx="18" cy="12" r="1.6" fill="currentColor" />
  </Icon>
);

export const IconTrendingUp = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="M16 7h6v6" />
    <path d="m22 7-8.5 8.5-5-5L2 17" />
  </Icon>
);

// Rest timer readout in the session bar. Lucide's "timer": the stopwatch crown, the dial, and a
// hand pointing UP-and-in from centre -- which matches the count-UP model rather than a countdown.
// The bar's number is deliberately bare digits (no "Rest" label) because Playwright's getByText is
// a case-insensitive substring and would collide with the Settings "Rest timer" toggle, so this
// glyph is what carries the meaning visually; the accessible name lives on the wrapping element.
export const IconTimer = (props) => (
  <Icon {...props}>
    <line x1="10" y1="2" x2="14" y2="2" />
    <line x1="12" y1="14" x2="15" y2="11" />
    <circle cx="12" cy="14" r="8" />
  </Icon>
);

// Lucide "eye" / "eye-off". The show / hide toggle on password fields (PasswordInput).
export const IconEye = (props) => (
  <Icon {...props}>
    <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);

export const IconUserCheck = (props) => (
  <Icon {...props}>
    <path d="m16 11 2 2 4-4" />
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
  </Icon>
);

export const IconMessageQuestion = (props) => (
  <Icon {...props}>
    <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <path d="M12 17h.01" />
  </Icon>
);

export const IconEyeOff = (props) => (
  <Icon {...props}>
    <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
    <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
    <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
    <path d="m2 2 20 20" />
  </Icon>
);

// The AI connector's consent page and Settings section.
export const IconLock = (props) => (
  <Icon {...props}>
    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </Icon>
);

export const IconLink = (props) => (
  <Icon {...props}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Icon>
);

export const IconUnlink = (props) => (
  <Icon {...props}>
    <path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71" />
    <path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71" />
    <line x1="8" x2="8" y1="2" y2="5" />
    <line x1="2" x2="5" y1="8" y2="8" />
    <line x1="16" x2="16" y1="19" y2="22" />
    <line x1="19" x2="22" y1="16" y2="16" />
  </Icon>
);

export const IconCopy = (props) => (
  <Icon {...props}>
    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </Icon>
);

// Lucide "square", filled and a little smaller, so it reads as Stop. The Log page's running timer.
export const IconStop = (props) => (
  <Icon {...props} fill="currentColor">
    <rect width="14" height="14" x="5" y="5" rx="2" />
  </Icon>
);

// The timed routine player's controls (phase 4): Lucide "pause", "skip-forward", "skip-back",
// "chevron-up" (the playing bar's "show more") and "users" (who is in the run).
export const IconPause = (props) => (
  <Icon {...props}>
    <rect x="14" y="3" width="5" height="18" rx="1" />
    <rect x="5" y="3" width="5" height="18" rx="1" />
  </Icon>
);

export const IconSkipForward = (props) => (
  <Icon {...props}>
    <path d="M21 4v16" />
    <path d="M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z" />
  </Icon>
);

export const IconSkipBack = (props) => (
  <Icon {...props}>
    <path d="M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-2.971 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z" />
    <path d="M3 20V4" />
  </Icon>
);

export const IconChevronUp = (props) => (
  <Icon {...props}>
    <path d="m18 15-6-6-6 6" />
  </Icon>
);

// The Family page's menu item. A house, never a cluster of circles: that would compete with Huddle's mark.
export const IconHouse = (props) => (
  <Icon {...props}>
    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Icon>
);

export const IconFlag = (props) => (
  <Icon {...props}>
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
    <line x1="4" x2="4" y1="22" y2="15" />
  </Icon>
);

export const IconUsers = (props) => (
  <Icon {...props}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </Icon>
);

// The timed player's minimize (Lucide "minimize-2"): arrows drawing in, the usual "make this smaller,
// it keeps going" glyph, top right where a full-screen player's close sits.
export const IconMinimize = (props) => (
  <Icon {...props}>
    <polyline points="4 14 10 14 10 20" />
    <polyline points="20 10 14 10 14 4" />
    <line x1="14" x2="21" y1="10" y2="3" />
    <line x1="3" x2="10" y1="21" y2="14" />
  </Icon>
);

// Lucide's "ellipsis": a card's ⋯ menu (the routines list hand-off).
export const IconEllipsis = (props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </Icon>
);

// Added in Duet loop 5 (N26 account menu, N18 Help search).
export const IconUser = (props) => (
  <Icon {...props}>
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </Icon>
);

export const IconCreditCard = (props) => (
  <Icon {...props}>
    <rect width="20" height="14" x="2" y="5" rx="2" />
    <line x1="2" x2="22" y1="10" y2="10" />
  </Icon>
);

// Lucide "bell": a trainer's reminder to a client, on the roster.
export const IconBell = (props) => (
  <Icon {...props}>
    <path d="M10.268 21a2 2 0 0 0 3.464 0" />
    <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
  </Icon>
);

export const IconBellOff = (props) => (
  <Icon {...props}>
    <path d="M10.268 21a2 2 0 0 0 3.464 0" />
    <path d="M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742" />
    <path d="m2 2 20 20" />
    <path d="M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05" />
  </Icon>
);

export const IconMail = (props) => (
  <Icon {...props}>
    <path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" />
    <rect x="2" y="4" width="20" height="16" rx="2" />
  </Icon>
);

export const IconLogOut = (props) => (
  <Icon {...props}>
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
  </Icon>
);

// Swap an exercise for another: arrows each way (lucide's arrow-right-left, drawn to the set's weight).
export const IconSwap = (props) => (
  <Icon {...props}>
    <path d="m16 3 4 4-4 4" />
    <path d="M20 7H4" />
    <path d="m8 21-4-4 4-4" />
    <path d="M4 17h16" />
  </Icon>
);

export const IconSearch = (props) => (
  <Icon {...props}>
    <path d="m21 21-4.34-4.34" />
    <circle cx="11" cy="11" r="8" />
  </Icon>
);

export const IconZoomIn = (props) => (
  <Icon {...props}>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.34-4.34" />
    <path d="M11 8v6" />
    <path d="M8 11h6" />
  </Icon>
);

export const IconZoomOut = (props) => (
  <Icon {...props}>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.34-4.34" />
    <path d="M8 11h6" />
  </Icon>
);

export const IconImage = (props) => (
  <Icon {...props}>
    <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
  </Icon>
);

// The filled halves of the phone tabs' five icons (TabsNav.jsx): the chosen tab wears its icon filled
// in, as an iPhone's own tab bars do. Our own drawings, on the outline icons' geometry, so one can fade
// into the other without moving. The lines inside a filled shape are cut out of it, so the bar shows
// through them in either theme.
function CutOut({ shape, lines }) {
  const id = useId();
  return (
    <>
      <mask id={id}>
        <rect width="24" height="24" fill="#fff" stroke="none" />
        <g stroke="#000">{lines}</g>
      </mask>
      <g mask={`url(#${id})`} fill="currentColor">
        {shape}
      </g>
    </>
  );
}

export const IconDumbbellFilled = (props) => (
  <Icon strokeWidth={2.6} {...props}>
    <path d="m7 7 10 10" />
    <path strokeWidth={3.3} d="m3.6 9.4 5.8-5.8" />
    <path strokeWidth={3.3} d="m14.6 20.4 5.8-5.8" />
    <path d="m2.6 5.4 2.8-2.8" />
    <path d="m18.6 21.4 2.8-2.8" />
  </Icon>
);

export const IconClockFilled = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <CutOut
      shape={<circle cx="12" cy="12" r="10" />}
      lines={<path strokeWidth={2} d="M12 6.5V12l3.8 2" />}
    />
  </Icon>
);

export const IconTrophyFilled = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16" />
    <path fill="currentColor" d="M18 2H6v7a6 6 0 0 0 12 0Z" />
    <path fill="currentColor" d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22h10c0-1.76-.85-3.25-2.03-3.79-.5-.23-.97-.66-.97-1.21v-2.34Z" />
  </Icon>
);

export const IconClipboardListFilled = (props) => (
  <Icon strokeWidth={1.5} {...props}>
    <CutOut
      shape={<rect x="4" y="4" width="16" height="18" rx="2" />}
      lines={
        <>
          <path strokeWidth={1.9} d="M12 11.5h4M12 16.5h4M8 11.5h.01M8 16.5h.01" />
          <rect width="8" height="4" x="8" y="2" rx="1" />
        </>
      }
    />
    <rect fill="currentColor" strokeWidth={0.6} width="7" height="3" x="8.5" y="2.3" rx="1" />
  </Icon>
);

// A line has no inside, so what is under it is shaded.
export const IconTrendingUpFilled = (props) => (
  <Icon strokeWidth={2.6} {...props}>
    <path stroke="none" fill="currentColor" opacity={0.32} d="m2 17 6.5-6.5 5 5L22 7v11a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3Z" />
    <path d="M16 7h6v6" />
    <path d="m22 7-8.5 8.5-5-5L2 17" />
  </Icon>
);
