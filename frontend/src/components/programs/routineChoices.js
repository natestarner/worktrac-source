import { exerciseCount, exercisesText } from '../../utils/routineCard';

// What a program can be given, one row for each routine (RoutinePickList.jsx). Every one of the person's own is there
// ("why would it ever be hidden?" Nate, 2026-12-31). A program always has its own copy of a routine (Nate, 2026-12-30),
// and nobody has to know that until it matters: a copy just like the original is the original to whoever is choosing,
// and one edited since is asked about when the routine is picked, as its row's second version.
//
// `uses`: the program's workouts as { routineId, week }, week null for a routine no week has now. `routineById`: what
// each of those is in the program, which can be changed there and not saved yet (programDraft.js#draftRoutines).
//
// Gives { own, yours }: what only the program has (from Explore or a link, or renamed there), then the person's own. A
// row's `versions` are what can be picked, each with `choice` (its key), `takes` (the id the program is to be given, or
// null for a copy beside the version it has: programDraft.js#withCopyOf) and, with two to tell apart, `here` and `says`.
export function routineChoices({ uses, routineById, routines, except = null }) {
  const has = [...new Set(uses.map((u) => u.routineId))].map((id) => routineById.get(id)).filter(Boolean);
  const listed = new Map(routines.map((r) => [r.id, r]));
  const originalOf = (r) => listed.get(r.listedRoutineId ?? r.id);
  const weeksOf = (r) => [...new Set(uses.filter((u) => u.routineId === r.id && u.week != null).map((u) => u.week))];
  const version = (r, extra) => ({ ...r, takes: r.id, choice: `own-${r.id}`, ...extra });
  const wanted = (list) => list.filter((v) => v.takes == null || v.takes !== except);
  const row = (r, versions) => ({ ...r, versions: wanted(versions) });

  const alone = has.filter((r) => originalOf(r)?.name !== r.name);
  return {
    own: alone.map((r) => row(r, [version(r)])).filter((r) => r.versions.length > 0),
    yours: routines
      .map((r) => {
        const here = has.filter((h) => originalOf(h) === r);
        const same = here.find((h) => sameRoutine(h, r));
        const edited = here.filter((h) => h.name === r.name && !sameRoutine(h, r));
        const original = { ...r, choice: `yours-${r.id}`, takes: same ? same.id : here.length > 0 ? null : r.id };
        if (edited.length === 0) return row(r, [original]);
        return row(r, [
          ...edited.map((h) => version(h, { here: true, weeks: weeksOf(h), says: contents(h, r), onlyTargets: onlyTargetsDiffer(h, r) })),
          { ...original, here: false, says: contents(r, edited[0]), onlyTargets: edited.every((h) => onlyTargetsDiffer(h, r)) },
        ]);
      })
      .filter((r) => r.versions.length > 0),
  };
}

// "3 exercises, without Dips": what `r` holds, and what sets it apart from `other`.
function contents(r, other) {
  const names = (x) => x.exercises.map((s) => s.exerciseName);
  const count = exercisesText(exerciseCount(r));
  const extra = names(r).filter((n) => !names(other).includes(n));
  const missing = names(other).filter((n) => !names(r).includes(n));
  if (extra.length + missing.length === 0) return `${count}, ${onlyTargetsDiffer(r, other) ? 'with other targets' : 'set up differently'}`;
  if (extra.length > 2 || missing.length > 2) return count;
  return [count, extra.length > 0 && `with ${extra.join(' and ')}`, missing.length > 0 && `without ${missing.join(' or ')}`].filter(Boolean).join(', ');
}

// Whether two routines are the same to do: name, steps, settings and this person's targets. Not their ids, which a copy
// has its own of; absent, null, false and empty are all "none".
function sameRoutine(a, b) {
  return a === b || contentOf(a) === contentOf(b);
}

// Nobody edited either, perhaps: a suggested weight taken on Log is a target too.
function onlyTargetsDiffer(a, b) {
  return contentOf(a, { targets: false }) === contentOf(b, { targets: false });
}

function contentOf(r, { targets = true } = {}) {
  const circuitAt = new Map((r.circuits ?? []).map((c, i) => [c.id, i + 1]));
  const target = (t) => [t.targetWeight, t.targetReps, t.targetRepsMax, t.targetReps == null && t.targetWeight == null ? null : t.targetUnit, t.targetSetCount, t.targetSets?.map(target)];
  return JSON.stringify(
    [
      r.name,
      r.routineType === 'timed' ? [r.rounds, r.roundRestSeconds, r.roundRestUntilReady] : null,
      (r.circuits ?? []).map(({ id: _id, ...circuit }) => Object.entries(circuit).sort()),
      (r.exercises ?? []).map((s) => [
        s.exerciseId,
        targets && target(s),
        s.stepMode,
        s.durationSeconds,
        s.restAfterSeconds,
        s.note,
        s.section === 'main' ? null : s.section,
        circuitAt.get(s.circuitId),
        (s.alternatives ?? []).map((x) => [x.exerciseId, x.note]),
        (s.chosen?.exerciseId ?? s.exerciseId) === s.exerciseId ? null : s.chosen.exerciseId,
      ]),
    ],
    (_key, value) => (value === false || value === '' || value === undefined || (Array.isArray(value) && value.length === 0) ? null : value),
  );
}
