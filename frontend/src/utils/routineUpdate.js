import { formatRestTime } from './datetime';
import { LoopWord, SECTION_NAMES, circuitName, countsSets, isLoose as onItsOwn, repeatsText, restAfterCircuit, restText as restWords, roundRestOf, setsLabel } from './timedSteps';

// The words for "Pat S. updated this routine": what changed on the routine a copy was made from
// (RoutineUpdateDto, GET .../update). The server sends facts (a field, its value before and after); the
// sentences are here. Pure.

export const UPDATE_GROUPS = [
  { kind: 'added', label: 'Added' },
  { kind: 'changed', label: 'Changed' },
  { kind: 'moved', label: 'Moved' },
  { kind: 'removed', label: 'Removed' },
];

// The sheet's list: the groups that have something in them, in the order above. What changed about the
// routine itself comes first under Changed, as rows with no exercise, then its circuits. `timed`: how the copy
// plays now, which decides what a circuit is called.
export function updateGroups(update, timed = true) {
  const circuits = circuitsIn(update, timed);
  const rows = [
    ...(update?.routine ?? []).map((detail) => ({ kind: 'changed', name: ROUTINE_FIELDS[detail.field], details: [routineDetail(detail)] })),
    ...circuitRows(circuits),
    ...(update?.steps ?? []).map((step) => ({
      kind: step.kind,
      name: step.exerciseName,
      imageKey: step.imageKey ?? null,
      exercise: true,
      details:
        step.kind === 'moved'
          ? [`Now step ${step.position}`]
          : stepLines(step.details ?? [], circuits),
    })),
    // A field this build doesn't know (a newer server) has no words here, so it is left out.
  ].filter((row) => row.name && (row.exercise || row.circuit || row.details[0]));
  return UPDATE_GROUPS.map((group) => ({ ...group, rows: rows.filter((row) => row.kind === group.kind) })).filter(
    (group) => group.rows.length > 0,
  );
}

const ROUTINE_FIELDS = { name: 'Name', type: 'How it plays', rounds: 'Rounds', roundRest: 'Rest between rounds', cover: 'Cover photo' };

function routineDetail({ field, from, to }) {
  if (field === 'cover') return 'A new one.';
  if (field === 'type') return change(typeText(from), typeText(to));
  if (field === 'roundRest') return change(restText(from), restText(to));
  return change(from, to);
}

function typeText(type) {
  return type === 'timed' ? 'Timed' : 'Self-paced';
}

// Its settings on one line ("0:45 · Rest 0:15"), and its sets and reps, a note, which can be long, each
// alternative and what is the exercise's own on lines of their own.
function stepLines(details, circuits) {
  const alone = (d) => d.field === 'note' || d.field === 'targets' || d.field.startsWith('alternative') || d.field in EXERCISE_PARTS;
  const settings = details.filter((d) => !alone(d)).map((d) => (d.field === 'circuit' ? circuitDetail(d, circuits) : stepDetail(d))).filter(Boolean).join(' · ');
  return [settings, ...details.filter(alone).map(stepDetail)].filter(Boolean);
}

function stepDetail({ field, from, to }) {
  if (field === 'time') return from == null ? timeText(to) : change(timeText(from), timeText(to));
  if (field === 'rest') return from == null ? `Rest ${restText(to)}` : `Rest ${change(restText(from), restText(to))}`;
  if (field === 'targets') return to == null ? 'No sets or reps now' : from == null ? targetsText(to) : change(targetsText(from), targetsText(to));
  if (field === 'section') return `In the ${(SECTION_NAMES[to] ?? SECTION_NAMES.main).toLowerCase()}`;
  if (field === 'position') return `Now step ${to}`;
  if (field === 'note') return to == null ? 'Note removed' : `Note: ${to}`;
  if (field === 'alternative') return to == null ? `Not an alternative now: ${from}` : `New alternative: ${to}`;
  if (field === 'alternativeKept') return `Not an alternative now: ${from}. You do this one, so it stays yours.`;
  if (field === 'alternativeNote') return to == null ? `${from}: note removed` : `${from}: ${to}`;
  if (field === 'alternativeExercise') return EXERCISE_PARTS[to] && `${from}: ${EXERCISE_PARTS[to].changed.toLowerCase()}`;
  if (field in EXERCISE_PARTS) return EXERCISE_PARTS[field][to == null ? 'gone' : from == null ? 'added' : 'changed'];
  return null;
}

// The exercise's own, which an update brings to one that came with the routine (ExerciseComparison.java). Its muscles
// and how it is weighed are never none.
const EXERCISE_PARTS = {
  video: { added: 'New how-to video', changed: 'New how-to video', gone: 'How-to video removed' },
  picture: { added: 'New picture', changed: 'New picture', gone: 'Picture removed' },
  muscles: { changed: 'Muscles worked changed' },
  loadType: { changed: 'How its weight is entered changed' },
};

// ## Circuits: { now, then }, the copy's and its original's, each { was, circuit, exercises, name, timed }

function circuitsIn(update, timedNow) {
  const type = update?.routine?.find((d) => d.field === 'type')?.to;
  const named = (list, timed) =>
    (list ?? []).map((c, i) => ({
      ...c,
      timed,
      name: circuitName(
        list.map((other) => other.circuit),
        i,
        list.map((other) => other.exercises),
        c.firstExercise,
        timed,
      ),
    }));
  return { now: named(update?.circuitsNow, timedNow), then: named(update?.circuitsThen, type ? type === 'timed' : timedNow) };
}

// Exercises on their own are no circuit to anybody, several sets of one neither.
const isLoose = (c) => onItsOwn(c.circuit, c.exercises, c.timed);
const nameOf = (c) => c.name ?? (isLoose(c) ? SECTION_NAMES.main : LoopWord(c.exercises, c.circuit.oneAtATime));

function circuitRows({ now, then }) {
  const rows = then.map((after, i) => {
    const before = after.was == null ? null : now[after.was];
    const last = i === then.length - 1;
    const loose = isLoose(after);
    if (loose && before && !isLoose(before)) return { kind: 'removed', name: nameOf(before), details: ['Its exercises stay, on their own.'] };
    if (loose && !before && after.circuit.rounds < 2) return null;
    const details = circuitLines(before && loose === isLoose(before) ? before : null, after, last);
    if (before && details.length === 0) return null;
    return { kind: before ? 'changed' : 'added', name: nameOf(after), details };
  });
  const gone = now.filter((c, i) => !isLoose(c) && !then.some((after) => after.was === i));
  return [...rows.filter(Boolean), ...gone.map((c) => ({ kind: 'removed', name: nameOf(c), details: [] }))].map((row) => ({ ...row, circuit: true }));
}

// What one circuit is, or with `before` only what is different about it.
function circuitLines(before, after, last) {
  const said = (text) => {
    const [from, to] = [before && text(before), text(after)];
    return from === to ? null : !before ? to : { from, to };
  };
  const repeats = said((c) => repeatsText(c.circuit, c.exercises));
  const round = countsSets(after.circuit, after.exercises) ? 'sets' : 'rounds';
  const rest = (of) => said((c) => (c.timed ? (restWords(of(c.circuit)) ?? '').toLowerCase() : ''));
  const between = after.circuit.rounds > 1 ? rest(roundRestOf) : null;
  const onwards = last ? null : rest(restAfterCircuit);
  const line = (what, value) => value && (value.to === undefined ? `${what} ${value}` : `${what} ${change(value.from || 'none', value.to || 'none')}`);
  const own = (c) => c.circuit.name?.trim() || null;
  return [
    before && own(before) !== own(after) ? change(nameOf(before), nameOf(after)) : null,
    [repeats && (repeats.to === undefined ? repeats : change(repeats.from, repeats.to)), line(`Rest between ${round}`, between), line('Rest after it', onwards)].filter(Boolean).join(' · '),
  ].filter(Boolean);
}

// An exercise in another circuit than before.
function circuitDetail({ from, to }, { now, then }) {
  const after = then[Number(to)];
  if (!after) return null;
  if (isLoose(after)) {
    const before = now[Number(from)];
    if (!before || isLoose(before)) return null;
    return after.exercises === 1 ? 'On its own now' : `Not in ${nameOf(before)} now`;
  }
  return `In ${nameOf(after)}`;
}

// The server's "4x6-8", "3x12,10,8", "3x" or "x10" (PlanTarget#text) as the Target says it: "4 sets · 6–8 reps".
function targetsText(text) {
  const [sets, reps] = text.split('x');
  const words = [Number(sets) > 0 && setsLabel(Number(sets)), reps && `${reps.split(',').map((r) => r.replace('-', '–') || '–').join(', ')} ${reps === '1' ? 'rep' : 'reps'}`];
  return words.filter(Boolean).join(' · ');
}

function timeText(time) {
  return time === 'until_done' ? 'Until done' : formatRestTime(Number(time));
}

function restText(rest) {
  if (rest === 'until_ready') return 'until ready';
  return rest == null ? 'none' : formatRestTime(Number(rest));
}

export function change(from, to) {
  return `${from} \u2192 ${to}`;
}

export function possessive(name) {
  return `${name}\u2019s`;
}
