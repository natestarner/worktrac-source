// The words and order of the programs list (components/programs/ProgramsList.jsx), as routineCard.js has the routines'.
import { byName, fold } from './routineCard';
import { programWho } from './programWords';

export const PROGRAM_SORTS = [
  { value: 'doing', label: 'In progress first' },
  { value: 'newest', label: 'Newest first' },
  { value: 'name', label: 'Name A–Z' },
];

export function programSortLabel(sort) {
  return (PROGRAM_SORTS.find((s) => s.value === sort) ?? PROGRAM_SORTS[0]).label;
}

// `programs` arrives newest first. `active` is the one this person is doing, or null.
export function sortPrograms(programs, sort, active) {
  if (sort === 'name') return [...programs].sort((a, b) => byName.compare(a.name, b.name));
  if (sort === 'newest' || !active) return programs;
  return [active, ...programs.filter((p) => p !== active)];
}

export function filterPrograms(programs, query) {
  const needle = fold(query.trim());
  return programs.filter((p) => [p.name, programWho(p)].some((words) => fold(words).includes(needle)));
}
