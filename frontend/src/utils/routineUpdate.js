import { formatRestTime } from './datetime';
import { SECTION_NAMES } from './timedSteps';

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
// routine itself comes first under Changed, as rows with no exercise.
export function updateGroups(update) {
  const rows = [
    ...(update?.routine ?? []).map((detail) => ({ kind: 'changed', name: ROUTINE_FIELDS[detail.field], details: [routineDetail(detail)] })),
    ...(update?.steps ?? []).map((step) => ({
      kind: step.kind,
      name: step.exerciseName,
      imageKey: step.imageKey ?? null,
      exercise: true,
      details:
        step.kind === 'moved'
          ? [`Now step ${step.position}`]
          : stepLines(step.details ?? []),
    })),
    // A field this build doesn't know (a newer server) has no words here, so it is left out.
  ].filter((row) => row.name && (row.exercise || row.details[0]));
  return UPDATE_GROUPS.map((group) => ({ ...group, rows: rows.filter((row) => row.kind === group.kind) })).filter(
    (group) => group.rows.length > 0,
  );
}

const ROUTINE_FIELDS = { name: 'Name', type: 'How it plays', rounds: 'Rounds', roundRest: 'Rest between rounds' };

function routineDetail({ field, from, to }) {
  if (field === 'type') return change(typeText(from), typeText(to));
  if (field === 'roundRest') return change(restText(from), restText(to));
  return change(from, to);
}

function typeText(type) {
  return type === 'timed' ? 'Timed' : 'Self-paced';
}

// Its settings on one line ("0:45 · Rest 0:15"), and a note, which can be long, and each alternative on
// lines of their own.
function stepLines(details) {
  const alone = (d) => d.field === 'note' || d.field.startsWith('alternative');
  const settings = details.filter((d) => !alone(d)).map(stepDetail).filter(Boolean).join(' · ');
  return [settings, ...details.filter(alone).map(stepDetail)].filter(Boolean);
}

function stepDetail({ field, from, to }) {
  if (field === 'time') return from == null ? timeText(to) : change(timeText(from), timeText(to));
  if (field === 'rest') return from == null ? `Rest ${restText(to)}` : `Rest ${change(restText(from), restText(to))}`;
  if (field === 'section') return `In the ${(SECTION_NAMES[to] ?? SECTION_NAMES.main).toLowerCase()}`;
  if (field === 'position') return `Now step ${to}`;
  if (field === 'note') return to == null ? 'Note removed' : `Note: ${to}`;
  if (field === 'alternative') return to == null ? `Not an alternative now: ${from}` : `New alternative: ${to}`;
  if (field === 'alternativeKept') return `Not an alternative now: ${from}. You do this one, so it stays yours.`;
  if (field === 'alternativeNote') return to == null ? `${from}: note removed` : `${from}: ${to}`;
  return null;
}

function timeText(time) {
  return time === 'until_done' ? 'Until done' : formatRestTime(Number(time));
}

function restText(rest) {
  if (rest === 'until_ready') return 'until ready';
  return rest == null ? 'none' : formatRestTime(Number(rest));
}

function change(from, to) {
  return `${from} \u2192 ${to}`;
}
