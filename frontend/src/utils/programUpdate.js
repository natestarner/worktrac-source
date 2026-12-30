import { count } from './programWords';
import { UPDATE_GROUPS, change } from './routineUpdate';

// The words for "Huddle updated this program": what changed on the program a copy was made from
// (ProgramUpdateDto, GET .../update), in a routine update's own groups. The server sends facts. Pure.
export function programUpdateGroups(update) {
  if (!update) return [];
  const rows = [
    update.nameTo && { kind: 'changed', name: 'Name', details: [`Now ${update.nameTo}`] },
    update.timesTo && { kind: 'changed', name: 'Times around', details: [change(timesText(update.timesFrom), timesText(update.timesTo))] },
    update.noteChanged && { kind: 'changed', name: 'Note', details: ['A new one.'] },
    update.coverChanged && { kind: 'changed', name: 'Cover photo', details: ['A new one.'] },
    ...update.routines.map((r) => ({ kind: 'changed', name: r.name, details: [countsText(r.changes), r.edited && EDITED].filter(Boolean) })),
    ...merged(update.workouts),
    ...(update.weeks ?? []).map((w) => ({ kind: 'changed', name: `Week ${w.week}`, details: [weekWords(w)] })),
    (update.targetWeeks ?? []).length > 0 && { kind: 'changed', name: 'Sets and reps', details: [weeksText(update.targetWeeks)] },
    ...update.reorderedWeeks.map((week) => ({ kind: 'moved', name: `Week ${week}`, details: ['In a new order'] })),
  ].filter(Boolean);
  return UPDATE_GROUPS.map((group) => ({ ...group, rows: rows.filter((row) => row.kind === group.kind) })).filter(
    (group) => group.rows.length > 0,
  );
}

const EDITED = 'You’ve changed this one. Updating replaces your changes.';

// A week's name, or the note under it.
function weekWords({ name, was }) {
  if ((name ?? null) === (was ?? null)) return 'A new note.';
  return name ? `Now ${name}` : 'No name now.';
}

function timesText(times) {
  return times === 1 ? 'Once' : `${times} times`;
}

// "2 exercises changed, 1 added".
function countsText({ added, removed, changed, moved, other, cover }) {
  const parts = [[changed, 'changed'], [added, 'added'], [removed, 'removed'], [moved, 'moved']].filter(([n]) => n > 0);
  const words = parts.map(([n, what], i) => (i === 0 ? `${count(n, 'exercise')} ${what}` : `${n} ${what}`));
  if (words.length === 0 && other) words.push('How it plays');
  if (cover) words.push(words.length > 0 ? 'a new cover photo' : 'A new cover photo');
  return words.join(', ') || 'Its settings';
}

// The same thing happening to the same routine in several weeks is one row: "Core", "Weeks 1, 2 and 3".
function merged(workouts) {
  const rows = new Map();
  for (const w of workouts) {
    const replaced = w.kind === 'replaced';
    // A move says its own weeks, so each is a line.
    const key = [w.kind, w.name, w.toName].join('|');
    const row = rows.get(key) ?? { kind: replaced ? 'changed' : w.kind, name: w.name, toName: w.toName, weeks: [], moves: [] };
    if (w.kind === 'moved') row.moves.push(`Week ${w.fromWeek} to week ${w.week}`);
    else row.weeks.push(w.week);
    rows.set(key, row);
  }
  return [...rows.values()].map(({ kind, name, toName, weeks, moves }) => ({
    kind,
    name,
    details: moves.length > 0 ? moves : [toName ? `${weeksText(weeks)}: now ${toName}` : weeksText(weeks)],
  }));
}

function weeksText(weeks) {
  const each = [...new Set(weeks)];
  if (each.length === 1) return weeks.length > 1 ? `Week ${each[0]}, ${weeks.length} times` : `Week ${each[0]}`;
  return `Weeks ${each.slice(0, -1).join(', ')} and ${each[each.length - 1]}`;
}
