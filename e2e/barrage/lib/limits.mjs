// What a run must stay under, and the yes/no a run ends with.
//
// Suites hand their numbers to report.measure(key, value); judge() holds each one against its limit and
// writes the answer at the top of report.md. YES means every check passed and every number a suite owes
// arrived under its limit. A number that never arrived makes the answer INCOMPLETE, never YES.
//
// Two kinds of limit, and the report says which one it used:
//   last  what lower measured before (the slower of the 2026-11-02 and 2026-11-23 runs), times 1.5. Lower
//         varies that much from day to day; a real scaling mistake is several times slower, not 1.3 times.
//   feel  no earlier run measured it, so the limit is what a person waiting on that tap will put up with.
//         Once a run on lower has a number, turn it into a `last`. Where a phone saves first and sends
//         after (a start, a set), the limit is looser: nobody is kept waiting by it. Production's build
//         (e1e2b40) passes them on a local stack slowed to lower's speed.
//
// These are LOWER's limits. A laptop is faster and its database has no 5-DTU cap, so a local run is only
// judged against another local run: --against <that run's results.json>.
const last = (suite, key, label, measured, unit = 'ms', times = 1.5) =>
  ({ suite, key, label, unit, basis: `last run ${measured} ${unit}`, max: Math.round(measured * times) });
const feel = (suite, key, label, max, unit = 'ms') => ({ suite, key, label, unit, basis: 'first measured now', max });

export const LIMITS = [
  last('api:bench', 'bench.full', 'five years of History, holding nothing', 3508),
  last('api:bench', 'bench.unchanged', 'History, nothing changed (every open and reload)', 469),
  last('api:bench', 'bench.scoped', 'History after a logged set', 266),
  last('api:bench', 'bench.ordinary', 'History after a set on another device', 1014),
  last('api:bench', 'bench.oldMonth', 'History, one old month changed', 1094),
  last('api:bench', 'bench.widest', 'History, oldest and newest months changed', 3733),
  last('api:bench', 'bench.history', 'GET /history (older apps)', 3507),
  last('api:bench', 'bench.prs', 'GET /prs', 697),
  last('api:bench', 'bench.overview12', 'Trends overview, 12 weeks', 625),
  last('api:bench', 'bench.overviewAll', 'Trends overview, all', 501),
  last('api:bench', 'bench.trendAll', 'one exercise\'s trend, all', 339),
  last('api:bench', 'bench.records', 'one exercise\'s records', 269),
  last('api:bench', 'bench.summary', 'one exercise\'s summary (Log)', 262),
  last('api:load', 'load.scoped', 'household mid-workout: History after a set, p95', 1260),
  last('api:load', 'load.ordinary', 'household mid-workout: the other devices\' History, p95', 3594),
  last('api:load', 'load.write', 'household mid-workout: logging a set, p95', 1915),
  last('perf', 'perf.firstLoad', 'phone: History on a new device', 5100),
  last('perf', 'perf.reload', 'phone: History reopened', 900, 'ms', 3),
  last('perf:stats', 'perf.prs', 'phone: open PRs', 220, 'ms', 4),
  last('perf:stats', 'perf.trends', 'phone: open Trends', 640, 'ms', 2),
  last('perf:stats', 'perf.trendsAll', 'phone: Trends, all time', 750, 'ms', 2),
  last('perf:stats', 'perf.reloadTrends', 'phone: app opened on Trends', 900, 'ms', 2),

  feel('api:routines', 'routines.list', 'the list with 30 full routines', 1000),
  feel('api:routines', 'routines.listCircuits', 'the list with 30 routines with circuits', 1000),
  feel('api:routines', 'routines.listTogether', 'eight phones reading that list at once, p95', 5000),
  feel('api:routines', 'routines.save', 'saving a routine', 2000),
  feel('api:routines', 'routines.saveCircuits', 'saving one with circuits and tags', 2000),
  feel('api:routines', 'routines.start', 'starting a routine the first time', 1500),
  feel('api:routines', 'routines.startCircuits', 'starting one with circuits the first time', 1500),
  feel('api:routines', 'routines.startAgain', 'starting it again', 1500),
  feel('api:routines', 'routines.startEdited', 'starting it after an edit', 1500),
  feel('api:routines', 'routines.set', 'a set inside a routine', 1000),
  feel('api:routines', 'routines.setVsPlain', 'a set inside a routine, against a plain one', 2, 'times'),
  feel('api:routines', 'routines.choice', 'choosing an alternative', 1000),
  feel('api:routines', 'routines.report', 'progress of a routine done 150 times', 2000),
  feel('api:routines', 'routines.watchReads', 'the phone re-reading 8 exercises after the Watch', 2000),
  feel('api:starts', 'starts.start', '16 people starting together, p95', 4000),
  feel('api:starts', 'starts.set', 'their first set, p95', 5000),
  feel('api:offline-burst', 'offline.write', '12 phones back online: each queued set, p95', 3000),
  feel('api:offline-burst', 'offline.drain', '12 phones back online: all 360 sets saved', 120000),
  feel('api:trainer', 'trainer.roster', 'the client list, 40 clients', 1500),
  feel('api:trainer', 'trainer.open', 'three trainers opening the app together, slowest', 15000),
  feel('api:upgrade-wave', 'wave.today.giveUps', 'everyone re-downloading over a minute: phones that gave up', 0, 'phones'),
  feel('api:upgrade-wave', 'wave.today.done', 'the same: last phone done', 180000),
  feel('api:upgrade-wave', 'wave.today.set', 'the same: logging a set meanwhile, p95', 5000),
  feel('api:upgrade-wave', 'wave.rush.done', 'everyone re-downloading in 5 seconds: last phone done', 300000),
  feel('api:upgrade-wave', 'wave.rush.set', 'the same: logging a set meanwhile, p95', 20000),
];

// Sizes don't depend on the machine: the seed is the same everywhere, so production's build measured on a
// local stack is the baseline for lower too. Compressed, as a phone downloads it: 2.5 with the fields that
// production's build (e1e2b40) doesn't send taken out, 2026-12-27. With them it is 123 and 6 KB.
const size = (suite, key, label, kb) => ({ suite, key, label, unit: 'KB', basis: `production's build ${kb} KB`, max: Math.round(kb * 1.25) });
export const SIZE_LIMITS = [
  size('api:bench', 'bench.downloadKb', 'download size of five years of History', 114),
  size('api:routines', 'routines.downloadKb', 'download size of a year of routines in History', 6),
];

// A local run against another local run: half as slow again, and never on a difference under 150 ms, which
// is noise on a shared machine.
const againstLimit = (unit, base) => (unit === 'ms' ? Math.round(Math.max(base * 1.5, base + 150))
  : unit === 'KB' ? Math.round(base * 1.25) : Math.max(base * 1.5, base + 1));

// The answer, on report.verdict: { answer: YES | NO | INCOMPLETE, says, failed, over, missing, rows }.
export function judge(report, { target, suites, against = null }) {
  const owed = [...LIMITS, ...SIZE_LIMITS].filter((l) => suites.includes(l.suite));
  const rows = [];
  const over = [];
  const missing = [];
  for (const l of owed) {
    const got = report.measures[l.key];
    const relative = target === 'local' && l.unit !== 'KB';
    const base = against?.measures?.[l.key];
    const max = relative ? (base == null ? null : againstLimit(l.unit, base)) : l.max;
    if (got == null) missing.push(l.label);
    else if (max != null && got > max) over.push(`${l.label}: ${show(got, l.unit)}, limit ${show(max, l.unit)}`);
    rows.push([l.label, got == null ? 'not measured' : show(got, l.unit), max == null ? '-' : show(max, l.unit),
      relative ? (base == null ? '-' : `other run ${show(base, l.unit)}`) : l.basis,
      got == null ? 'MISSING' : max == null ? '-' : got > max ? 'OVER' : 'ok']);
  }
  const failed = report.results.filter((r) => r.status === 'fail').map((r) => `[${r.suite}] ${r.check}`);
  const judged = target !== 'local' || against;
  // A build without a feature has nothing to measure for it: expected of an old build on a local stack.
  const unproven = target === 'local' ? [] : missing;
  const answer = failed.length || over.length ? 'NO' : unproven.length || !judged ? 'INCOMPLETE' : 'YES';
  report.verdict = {
    answer,
    says: { YES: 'every check passed and every number is under its limit',
      NO: 'something failed or went over its limit',
      INCOMPLETE: judged ? 'nothing failed, but not everything was measured' : 'nothing failed; a local run has no speed limits without --against' }[answer],
    failed, over, missing, rows,
  };
  return report.verdict;
}

function show(value, unit) {
  if (unit === 'ms') return value >= 10000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
  if (unit === 'KB') return `${Math.round(value)} KB`;
  return `${Math.round(value * 100) / 100} ${unit}`;
}
