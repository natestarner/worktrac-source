import { digestedWorkouts, isoDay, localDay, mondayOf } from './statsFromHistory';
import { recordsByWorkout } from './historyPrFlags';
import { displayWeight } from './formulas';
import { secondsBetween } from './routineRuns';

// The Family page (components/family/FamilyPage.jsx), worked out on the device from the History it already
// holds for each person: the same digests Trends and the "This week" widget read (useStatsFromHistory), with
// sets still waiting to sync folded in. Nothing here asks the server anything, so the page is the same with
// no signal. docs/architecture/family-page.md.
//
// ## Nobody is ranked
//
// Every output keeps people in the household's own order, and none of them puts one person's number beside
// another's: the totals are the family's, a person's progress is against their own start, and a record is
// against their own old best. Keep it so (.claude/rules/family-page.md).
//
// ## "Together" is certain or it is not said
//
// Two people trained together when their routine runs share a group key: the routine was started for both of
// them (routine_runs.group_key, sent as HistoryRunDto.groupKey). Two people logging at the same time on their
// own is a guess, and never counts. A key only one person on this device carries is not together either: the
// other person is not somebody this sign-in can see.

const E7 = 1e7;
const MONTHS = 12;
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const MIN_FOR_USUAL_DAYS = 4;
const MILESTONES = [10, 25, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
// A first time is news once someone has a History to be new against; their first workouts are all firsts.
const WORKOUTS_BEFORE_FIRSTS = 3;
const PICTURES = 4;

const startMs = (session) => (session.startedAt ? Date.parse(session.startedAt) : Number.POSITIVE_INFINITY);
const dayOfWeek = (day) => new Date(day * 86400000).getUTCDay();
const monthKey = (day) => isoDay(day).slice(0, 7);

// `feeds` is one `{ person, digests, live }` per person, in the household's order. Read once per change: each
// person's workouts oldest first with the day each counts for, and every workout done together.
//
// `live` is `{ id, runs }` for a workout in progress with sets still waiting to sync: its id (null before the
// server has it) and the runs History already holds for it. See runsIn.
export function buildFamily(feeds, { zone, now }) {
  const lives = new Map(feeds.map(({ person, live }) => [person.id, live ?? null]));
  const people = feeds.map(({ person, digests }) => ({
    person,
    digests,
    workouts: digestedWorkouts(digests)
      .map((session) => {
        const ms = startMs(session);
        return { session, ms, day: localDay(Number.isFinite(ms) ? ms : now, zone) };
      })
      .sort((a, b) => a.ms - b.ms),
  }));

  const byKey = new Map();
  people.forEach(({ person, workouts }, row) => {
    for (const workout of workouts) {
      for (const run of runsIn(workout.session, lives.get(person.id))) {
        if (!run.groupKey) continue;
        let group = byKey.get(run.groupKey);
        if (!group) {
          group = { key: run.groupKey, routineId: run.routineId, name: run.routineName, members: [], seconds: 0, ms: workout.ms, day: workout.day };
          byKey.set(run.groupKey, group);
        }
        if (group.members.some((m) => m.person.id === person.id)) continue;
        group.members.push({ person, row, workout, run });
        // One length for the workout: the longest anyone was in it. Never the sum, or three people make an hour three.
        group.seconds = Math.max(group.seconds, Number(run.seconds) || 0);
        if (workout.ms < group.ms) {
          group.ms = workout.ms;
          group.day = workout.day;
        }
      }
    }
  });
  const groups = [...byKey.values()].flatMap(onTheirDays).filter((g) => g.members.length >= 2).sort((a, b) => a.ms - b.ms);
  return { people, groups };
}

// One of them moved to another day afterwards wasn't there on the first: each is then on their own day. Close in time
// is one occasion, though the date changed at midnight between two of them.
const ONE_OCCASION_MS = 6 * 3600000;
function onTheirDays(group) {
  const parts = [];
  for (const member of [...group.members].sort((a, b) => a.workout.ms - b.workout.ms)) {
    const near = parts[parts.length - 1];
    const last = near?.[near.length - 1].workout;
    if (last && (last.day === member.workout.day || member.workout.ms - last.ms <= ONE_OCCASION_MS)) near.push(member);
    else parts.push([member]);
  }
  if (parts.length < 2) return [group];
  return parts.map((part, i) => ({
    ...group,
    key: `${group.key}-${i}`,
    members: group.members.filter((m) => part.includes(m)),
    seconds: Math.max(...part.map((m) => Number(m.run.seconds) || 0)),
    ms: part[0].workout.ms,
    day: part[0].workout.day,
  }));
}

// The routines done in a workout. History says so for a workout it holds. The workout in progress is this
// device's copy while any of its sets waits to sync (useStatsFromHistory), and that copy has no `runs`: they are
// what History already had for it (`live.runs`) and what each waiting set says of itself (`set.routineRun`, the
// run the device named when the routine was started). So a routine started for two people with no signal is
// "together" at once, as it is online, and not two workouts until the next sync.
function runsIn(session, live) {
  if (session.runs?.length) return session.runs;
  const runs = live && (session.id ?? null) === (live.id ?? null) ? [...(live.runs ?? [])] : [];
  for (const entry of session.entries ?? []) {
    for (const set of entry.sets ?? []) {
      const of = set.routineRun;
      if (!of?.groupKey || of.routineId == null) continue;
      let run = runs.find((r) => r.groupKey === of.groupKey);
      if (!run) runs.push((run = { routineId: of.routineId, routineName: of.routineName, seconds: null, parts: null, groupKey: of.groupKey }));
      const seconds = Math.round((Date.parse(set.loggedAt) - Date.parse(of.startedAt)) / 1000);
      if (seconds > (run.seconds ?? 0)) run.seconds = seconds;
    }
  }
  return runs;
}

// ── This week ─────────────────────────────────────────────────────────────────────────────────

// One row per person and a mark per day trained, for the week `back` weeks before this one. `workouts` counts
// each person's own, so three people training together is three; `together` counts those occasions once.
export function familyWeek(family, { zone, now, back = 0 }) {
  const today = localDay(now, zone);
  const start = mondayOf(today) - 7 * back;
  const inWeek = (day) => day >= start && day < start + 7;

  const rows = family.people.map(({ person }) => ({
    person,
    days: Array.from({ length: 7 }, () => ({ trained: false, with: [] })),
  }));
  let workouts = 0;
  let earliest = null;
  family.people.forEach(({ workouts: list }, row) => {
    for (const { day } of list) {
      if (earliest == null || day < earliest) earliest = day;
      if (!inWeek(day)) continue;
      rows[row].days[day - start].trained = true;
      workouts += 1;
    }
  });

  const bands = [];
  for (const group of family.groups) {
    const members = group.members.filter((m) => inWeek(m.workout.day));
    if (members.length < 2) continue;
    for (const member of members) {
      const cell = rows[member.row].days[member.workout.day - start];
      for (const other of members) if (other !== member && !cell.with.includes(other.person.name)) cell.with.push(other.person.name);
    }
    // Drawn only where everyone's mark is in one column, which is every case but a workout that crossed midnight.
    if (members.every((m) => m.workout.day === members[0].workout.day)) {
      bands.push({ day: members[0].workout.day - start, rows: members.map((m) => m.row).sort((a, b) => a - b) });
    }
  }

  return {
    start,
    end: start + 6,
    today: back === 0 ? today - start : null,
    rows,
    workouts,
    together: bands.length,
    bands,
    hasEarlier: earliest != null && earliest < start,
  };
}

// ── Time together ─────────────────────────────────────────────────────────────────────────────

// The hours trained together, as bars: the last twelve months, or week by week from `windowStart` when the
// device holds only that much (Free). Null when there is nothing to show, and the card is left out.
//
// Twelve months back from now rather than "this year", so the card does not empty itself every January 1.
export function timeTogether(family, { zone, now, windowStart = null }) {
  const today = localDay(now, zone);
  const bars = [];
  let slot;
  if (windowStart) {
    const first = mondayOf(localDay(windowStart, zone));
    const last = mondayOf(today);
    for (let week = first; week <= last; week += 7) {
      const date = new Date(week * 86400000);
      // Named where a month begins: the first Monday in it.
      bars.push({ key: isoDay(week), seconds: 0, month: date.getUTCDate() <= 7 ? date.getUTCMonth() : null, current: week === last });
    }
    slot = (day) => (day < first ? -1 : Math.floor((day - first) / 7));
  } else {
    const [year, month] = monthKey(today).split('-').map(Number);
    const keys = [];
    for (let back = MONTHS - 1; back >= 0; back -= 1) {
      const d = new Date(Date.UTC(year, month - 1 - back, 1));
      keys.push(d.toISOString().slice(0, 7));
      bars.push({ key: keys[keys.length - 1], seconds: 0, month: d.getUTCMonth(), current: back === 0 });
    }
    slot = (day) => keys.indexOf(monthKey(day));
  }

  let seconds = 0;
  let count = 0;
  const onDay = Array(7).fill(0);
  for (const group of family.groups) {
    if (group.day > today) continue;
    const at = slot(group.day);
    if (at < 0 || at >= bars.length) continue;
    bars[at].seconds += group.seconds;
    seconds += group.seconds;
    count += 1;
    onDay[dayOfWeek(group.day)] += 1;
  }
  if (count === 0) return null;

  return { seconds, count, bars, weekly: Boolean(windowStart), usualDays: usualDays(onDay, count) };
}

// "Wednesdays and Saturdays": the one or two days most of it happens on, or none when it is spread out.
function usualDays(onDay, count) {
  if (count < MIN_FOR_USUAL_DAYS) return [];
  const ranked = onDay.map((n, day) => ({ n, day })).sort((a, b) => b.n - a.n || a.day - b.day);
  const named = [];
  if (ranked[0].n / count >= 0.3) named.push(ranked[0]);
  if (named.length && ranked[1].n / count >= 0.25) named.push(ranked[1]);
  // Monday first, as the week is drawn.
  return named.sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7)).map(({ day }) => WEEKDAYS[day]);
}

// ── Since they started ────────────────────────────────────────────────────────────────────────

// One line per person: the exercise they have come back to most, from where they began on it to their best.
// The best, not the latest, so a lighter day never reads as going backwards. A person with nothing that has
// gone up yet has no line, and with no lines the card is left out.
//
// Weight first: the exercise with weight on that they have done on the most days. Someone who only trains at
// bodyweight gets their most-repeated one, in reps. Holds, distances and assisted machines are left out: more
// is not plainly better on those.
export function sinceTheyStarted(family, { zone }) {
  const lines = [];
  for (const { person, digests } of family.people) {
    const byExercise = new Map();
    for (const digest of digests) {
      for (const [exerciseId, part] of digest.exercises) {
        let ex = byExercise.get(exerciseId);
        if (!ex) {
          ex = { exerciseId, name: part.name, skip: false, weight: { days: 0, first: null, best: null }, reps: { days: 0, first: null, best: 0, at: null } };
          byExercise.set(exerciseId, ex);
        }
        ex.name = part.name;
        ex.skip ||= part.anyHold || part.assisted || part.distanceUnit != null;
        for (const point of part.sessions) {
          const top = point.heaviest;
          if (top?.loaded) {
            ex.weight.days += 1;
            ex.weight.first ??= { item: top, session: point.session };
            if (!ex.weight.best || top.lifted > ex.weight.best.lifted) ex.weight.best = top;
          } else if (point.bodyweightReps > 0) {
            ex.reps.days += 1;
            ex.reps.first ??= point.bodyweightReps;
            ex.reps.at ??= point.session;
            ex.reps.best = Math.max(ex.reps.best, point.bodyweightReps);
          }
        }
      }
    }
    const mostDays = (kind) => (a, b) => b[kind].days - a[kind].days || a.name.localeCompare(b.name);
    const candidates = [...byExercise.values()].filter((ex) => !ex.skip);
    const lifted = candidates
      .filter((ex) => ex.weight.days >= 2 && ex.weight.best.lifted > ex.weight.first.item.lifted)
      .sort(mostDays('weight'))[0];
    const counted = candidates.filter((ex) => ex.reps.days >= 2 && ex.reps.best > ex.reps.first).sort(mostDays('reps'))[0];

    if (lifted) {
      const { first, best } = lifted.weight;
      const unit = best.set.unit || 'lb';
      // Both in the unit of the best: someone who switched from lb to kg still reads one unit.
      const inUnit = (item) => ((item.set.unit || 'lb') === unit ? Number(item.set.weight) : displayWeight(item.lifted / E7, unit));
      lines.push({
        person,
        exerciseId: lifted.exerciseId,
        name: lifted.name,
        from: inUnit(first.item),
        to: inUnit(best),
        unit,
        since: localDay(first.session.startedAt, zone),
      });
    } else if (counted) {
      lines.push({
        person,
        exerciseId: counted.exerciseId,
        name: counted.name,
        from: counted.reps.first,
        to: counted.reps.best,
        unit: 'reps',
        since: localDay(counted.reps.at.startedAt, zone),
      });
    }
  }
  return lines;
}

// ── Day by day ────────────────────────────────────────────────────────────────────────────────

// The journal: the newest `days` days anyone trained, newest first, each a list of rows.
//
//   together   a routine started for several people, once, with everyone in it
//   workout    one person's workout
//   records    the new PRs in the workout above it (History's badge rule, recordsByWorkout)
//   firsts     exercises that person had never done before
//   milestone  the family's 10th, 25th, 50th... workout together
//   ago        what the family did a year ago today
//
// `full` is whether the device holds everyone's whole History. On Free with earlier workouts it does not, and a
// first time, a count since the beginning and "a year ago" would all be guesses: they are left out.
export function familyJournal(family, { zone, now, full, days = 14 }) {
  const today = localDay(now, zone);
  const byDay = new Map();
  // `ms` is when the workout began, `unit` which workout it is (two can begin in the same instant), and `part`
  // where a row sits under its workout.
  let units = 0;
  const add = (day, ms, unit, part, row) => {
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ ms, unit, part, row });
  };

  const grouped = new Map();
  family.groups.forEach((group, index) => {
    const unit = (units += 1);
    for (const member of group.members) grouped.set(member.workout.session, { ...group, unit });
    const lead = group.members[0];
    add(group.day, group.ms, unit, 0, {
      type: 'together',
      key: `together-${group.key}`,
      people: group.members.map((m) => m.person),
      name: group.name,
      seconds: group.seconds || null,
      exerciseIds: exercisesIn(lead.workout.session, lead.run).slice(0, PICTURES),
      personId: lead.person.id,
      sessionId: lead.workout.session.id,
    });
    if (full && MILESTONES.includes(index + 1)) {
      add(group.day, group.ms, unit, 9, { type: 'milestone', key: `milestone-${index + 1}`, count: index + 1, since: family.groups[0].day });
    }
  });

  for (const { person, workouts } of family.people) {
    const records = recordsByWorkout(workouts.map((w) => w.session));
    const done = new Set();
    workouts.forEach(({ session, ms: own, day: ownDay }, index) => {
      const entries = (session.entries ?? []).filter((e) => e.sets?.length);
      // What happened in a workout done together sits under that workout's one row, on its day.
      const group = grouped.get(session);
      const ms = group?.ms ?? own;
      const day = group?.day ?? ownDay;
      const unit = group?.unit ?? (units += 1);
      if (!group) {
        add(day, ms, unit, 0, {
          type: 'workout',
          key: `workout-${person.id}-${session.id ?? 'live'}`,
          person,
          name: workoutName(session),
          exercises: entries.length,
          seconds: secondsBetween(session.startedAt, session.endedAt),
          sessionId: session.id,
        });
      }
      const took = records.get(session.id);
      if (took) {
        add(day, ms, unit, 1, { type: 'records', key: `records-${person.id}-${session.id ?? 'live'}`, person, sessionId: session.id, records: took });
      }
      const firsts = entries.filter((e) => !done.has(e.exerciseId));
      if (full && index >= WORKOUTS_BEFORE_FIRSTS && firsts.length) {
        add(day, ms, unit, 2, {
          type: 'firsts',
          key: `firsts-${person.id}-${session.id ?? 'live'}`,
          person,
          sessionId: session.id,
          exercises: firsts.map((e) => ({ exerciseId: e.exerciseId, name: e.exerciseName, set: e.sets[0] })),
        });
      }
      for (const entry of entries) done.add(entry.exerciseId);
    });
  }

  if (full) {
    const ago = yearAgo(family, today);
    if (ago) add(today, Number.NEGATIVE_INFINITY, 0, 0, ago);
  }

  const all = [...byDay.keys()].filter((day) => day <= today).sort((a, b) => b - a);
  return {
    days: all.slice(0, days).map((day) => ({
      day,
      // Newest first, each workout followed by what happened in it.
      rows: byDay
        .get(day)
        .sort((a, b) => b.ms - a.ms || a.unit - b.unit || a.part - b.part)
        .map(({ row }) => row),
    })),
    more: all.length > days,
  };
}

// The same date last year: what the family did together, or who trained when it was more than one of them.
// One person's workout a year ago is theirs to find in their own History. Feb 29 looks at Feb 28.
function yearAgo(family, today) {
  const [year, month, date] = isoDay(today).split('-').map(Number);
  const then = new Date(Date.UTC(year - 1, month - 1, date));
  if (then.getUTCMonth() !== month - 1) then.setUTCDate(0);
  const day = Math.floor(then.getTime() / 86400000);
  const group = family.groups.find((g) => g.day === day);
  if (group) return { type: 'ago', key: 'ago', day, people: group.members.map((m) => m.person), name: group.name };
  const people = family.people.filter(({ workouts }) => workouts.some((w) => w.day === day)).map(({ person }) => person);
  return people.length >= 2 ? { type: 'ago', key: 'ago', day, people, name: null } : null;
}

// The exercises of one routine run inside a workout, in the workout's order: all of them unless the run says
// which (HistoryRunDto.parts).
function exercisesIn(session, run) {
  const entries = (session.entries ?? []).filter((e) => e.sets?.length);
  if (!run?.parts) return entries.map((e) => e.exerciseId);
  const inRun = new Set(run.parts.map((p) => p.exerciseId));
  return entries.filter((e) => inRun.has(e.exerciseId)).map((e) => e.exerciseId);
}

// What History calls the workout: the routines done in it, or just "Workout".
function workoutName(session) {
  const names = [...new Set((session.runs ?? []).map((r) => r.routineName).filter(Boolean))];
  if (names.length) return names.join(' + ');
  return session.routineName || 'Workout';
}
