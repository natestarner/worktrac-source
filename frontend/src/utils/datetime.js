// Session/set timestamps are stored and transmitted as UTC ISO strings; every date/time
// input, display label, and edit round-trip must convert to/from the viewer's local
// time here -- never slice a UTC ISO string directly for an <input> value.

// ⚠️ Every label below formats through `localeFormat`, never `toLocaleDateString(locale, options)`.
// The two print the same text, but the `toLocale*String` form builds a fresh Intl formatter on
// every call, and a formatter is expensive to build: on a five-year History (~1,800 workout
// headers, two or three labels each) it was ~2.2s of a 7s reload on a phone-speed CPU (4x
// throttled), and ~200ms of Trends' consistency grid. A formatter is built once per options shape
// and reused.
//
// Keyed on the viewer's current UTC offset as well: a formatter fixes the time zone when it is
// built, while `toLocale*String` reads it on each call. A device that changes zone with the app
// open (a flight) gets new formatters rather than labels in the zone it left. A daylight-saving
// change also builds new ones, which is harmless.
const formatters = new Map();

//
// ⚠️ An invalid date prints "Invalid Date", as `toLocale*String` does, instead of throwing: a
// formatter's `format` throws a RangeError on one, and a label rendered from a missing timestamp
// would otherwise take its whole screen down (a "Last time" summary with no date did, in
// ExerciseDetail's tests).
export function localeFormat(date, options) {
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  const key = `${new Date().getTimezoneOffset()}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', options);
    formatters.set(key, formatter);
  }
  return formatter.format(date);
}

// The IANA zone this device is in right now ("America/New_York"), or null when it won't say. Asked each time
// and never kept: a phone changes zone with the app open.
export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null; // a device set to a zone its browser doesn't know: never a reason to stop anything
  }
}

const MONTH_DAY = { month: 'short', day: 'numeric' };
const MONTH_DAY_YEAR = { month: 'short', day: 'numeric', year: 'numeric' };
const WEEKDAY_MONTH_DAY = { weekday: 'long', month: 'short', day: 'numeric' };
const SHORT_WEEKDAY_MONTH_DAY = { weekday: 'short', month: 'short', day: 'numeric' };
const WEEKDAY_MONTH_DAY_YEAR = { ...WEEKDAY_MONTH_DAY, year: 'numeric' };
const HOUR_MINUTE = { hour: 'numeric', minute: '2-digit' };

export function toLocalDateStr(iso) {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toLocalTimeStr(iso) {
  const d = new Date(iso);
  const h = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${mi}`;
}

export function localDateTimeToIso(dateStr, timeStr) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, mo - 1, d, hh, mm, 0, 0).toISOString();
}

// The same local date+time pair as epoch millis, and NULL rather than a throw when either input is
// incomplete. Both exist on purpose: localDateTimeToIso is called from submit handlers, where an
// unparseable date is a bug worth surfacing, while this is called during RENDER as someone types
// into an <input type="date"> -- which is empty or half-written for several keystrokes, and where
// `new Date(NaN).toISOString()` throws a RangeError that would take the whole tab down.
export function localDateTimeToMs(dateStr, timeStr) {
  const [y, mo, d] = String(dateStr ?? '').split('-').map(Number);
  const [hh, mm] = String(timeStr ?? '').split(':').map(Number);
  const ms = new Date(y, mo - 1, d, hh, mm, 0, 0).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function formatDateLabel(localDateStr) {
  const today = toLocalDateStr(new Date().toISOString());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const yesterday = toLocalDateStr(y.toISOString());
  if (localDateStr === today) return 'Today';
  if (localDateStr === yesterday) return 'Yesterday';
  const [yy, mm, dd] = localDateStr.split('-').map(Number);
  const d = new Date(yy, mm - 1, dd);
  return localeFormat(d, MONTH_DAY);
}

// A day in a sentence or under a chart, "Oct 1", with the year once it isn't this one. Never "Today" or
// "Yesterday", which read wrongly after "since".
export function formatShortDay(iso) {
  const date = new Date(iso);
  return localeFormat(date, date.getFullYear() === new Date().getFullYear() ? MONTH_DAY : MONTH_DAY_YEAR);
}

// Which past workout is being edited, in its page's heading ("Editing Mon, Dec 28"). A workout of today gets its time,
// "Dec 30, 6:30 PM", since today's own workout may be going too. Short, so it fits beside Done on a small phone.
export function editedWorkoutDay(iso) {
  if (isToday(iso)) return `${formatShortDay(iso)}, ${formatTime(iso)}`;
  return isThisYear(iso) ? localeFormat(new Date(iso), SHORT_WEEKDAY_MONTH_DAY) : formatShortDay(iso);
}

// The same workout on its Log set button: "Add set to Mon, Dec 28", "Add set to 6:30 PM workout".
export function addSetToWords(iso) {
  return `Add set to ${isToday(iso) ? `${formatTime(iso)} workout` : editedWorkoutDay(iso)}`;
}

function isToday(iso) {
  return toLocalDateStr(iso) === toLocalDateStr(new Date().toISOString());
}

function isThisYear(iso) {
  return new Date(iso).getFullYear() === new Date().getFullYear();
}

// A day as a heading: "Today", "Yesterday", "Sunday, Dec 20", and with the year once it isn't this one.
// `relative: false` never says Today or Yesterday, for a heading that names which day is being changed.
export function formatDayHeading(localDateStr, { relative = true } = {}) {
  const label = formatDateLabel(localDateStr);
  if (relative && (label === 'Today' || label === 'Yesterday')) return label;
  const [yy, mm, dd] = localDateStr.split('-').map(Number);
  const thisYear = yy === new Date().getFullYear();
  return localeFormat(new Date(yy, mm - 1, dd), thisYear ? WEEKDAY_MONTH_DAY : WEEKDAY_MONTH_DAY_YEAR);
}

// "6:32–7:16 PM", or "11:40 AM–12:20 PM" across noon. One time when both ends read the same: under a
// minute, "8:59 AM–8:59 AM" looked like a mistake (Duet, 2026-12-18).
export function formatTimeRange(startIso, endIso) {
  const start = formatTime(startIso);
  const end = formatTime(endIso);
  if (start === end) return start;
  const [clock, half] = start.split(/\s/);
  return half && end.endsWith(half) ? `${clock}–${end}` : `${start}–${end}`;
}

// A chart's date axis: "Mar 4" while everything plotted is this year, "Mar 4, 2024" on every tick
// once anything is not. Without the year a five-year chart labelled 2022 and 2025 alike (Duet,
// 2026-12-18). All or none, so two ticks never read as if they were in different years by accident.
//
// `relative: false` never says Today or Yesterday, for dates that name a whole week (the weekly chart).
export function dateAxisFormatter(localDateStrs, now = new Date(), { relative = true } = {}) {
  const thisYear = String(now.getFullYear());
  const withYear = localDateStrs.some((s) => typeof s === 'string' && !s.startsWith(thisYear));
  if (!withYear && relative) return formatDateLabel;
  return (localDateStr) => {
    const [yy, mm, dd] = localDateStr.split('-').map(Number);
    return localeFormat(new Date(yy, mm - 1, dd), withYear ? MONTH_DAY_YEAR : MONTH_DAY);
  };
}

export function formatTime(iso) {
  return localeFormat(new Date(iso), HOUR_MINUTE);
}

// "10:27 PM" for a workout started today, as it always read; "yesterday 11:40 PM" or "Dec 12, 9:00
// AM" for one started before, which a moved start or a workout past midnight is (Duet, 2026-12-14:
// a start moved to the day before still read as a time today).
export function startedLabel(iso) {
  const time = formatTime(iso);
  const day = formatDateLabel(toLocalDateStr(iso));
  if (day === 'Today') return time;
  return day === 'Yesterday' ? `yesterday ${time}` : `${day}, ${time}`;
}

// "1:30", and "1:52:30" from an hour up, which a long run or ride reaches.
export function formatRestTime(sec) {
  const s = sec % 60;
  if (sec >= 3600) {
    const minutes = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    return `${Math.floor(sec / 3600)}:${minutes}:${String(s).padStart(2, '0')}`;
  }
  const m = Math.floor(sec / 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// The shortest hold that can be logged, and it is a backend constraint rather than a taste call:
// LogSetRequest/EditSetRequest declare durationSeconds @Min(1). A 0 is therefore a 400, and a
// definitive 4xx is the one thing that ends a durable write's retries (shouldRetryWrite) -- so a
// hold logged at 0:00 isn't rejected with a chance to fix it, it is discarded for good behind a
// "Couldn't save that set" toast. Every control that can produce a duration clamps to this, and
// they must agree: the ± steppers, the DurationWheel, and the value handed to handleLogSet.
export const MIN_HOLD_SECONDS = 1;

// formatRestTime's inverse, and deliberately permissive about which of the two shapes it gets.
//
// Both have to work, because which one a person can type depends on their keyboard: "1:30" is the
// natural thing to write on a desktop and matches what the field displays, while a phone's numeric
// keypad has no colon at all, so on mobile the only thing you CAN type is a raw second count.
// Accepting either means neither platform has a worse experience than the other.
//
//   "1:30" -> 90     "90" -> 90      "2:" -> 120     ":45" -> 45      "1:5" -> 65
//
// Anything unparseable is 0, matching the plain numeric steppers' `parseFloat(raw) || 0`: a blank
// is a display state, never a validation gate that blocks logging.
export function parseDuration(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return 0;
  if (!text.includes(':')) {
    return Math.max(0, Math.round(parseFloat(text) || 0));
  }
  const [minutePart, secondPart] = text.split(':');
  const minutes = parseInt(minutePart, 10) || 0;
  const seconds = parseInt(secondPart, 10) || 0;
  return Math.max(0, minutes * 60 + seconds);
}

// Full date+time label for timestamps that can be arbitrarily old (admin portal signup/
// activity dates) -- formatDateLabel's "Today"/"Yesterday" relative framing only makes
// sense for recent workout activity. Handles null (e.g. an account with no sessions yet
// has no lastActivityAt).
// Date with no time of day, for things measured in days rather than minutes -- a subscription
// renewal or end date. Lives here rather than as an inline toLocaleDateString at the call site so
// every date the app renders keeps going through this module.
export function formatDate(iso) {
  if (!iso) return '—';
  return localeFormat(new Date(iso), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// A calendar day sent as "yyyy-mm-dd" with no time or zone (the admin portal's "last seen", a UTC
// day). Built from its parts rather than `new Date(str)`, which parses a bare date as UTC midnight
// and shows the day before anywhere west of Greenwich.
export function formatCalendarDay(dayStr) {
  if (!dayStr) return '—';
  const [y, m, d] = String(dayStr).split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return '—';
  return localeFormat(date, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  return localeFormat(new Date(iso), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
