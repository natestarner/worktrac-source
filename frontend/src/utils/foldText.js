// Case and accents ignored: "emile" finds "Émile", and "émile" finds "Emile" (Duet, 2026-12-18).
// Lowercase, decompose, drop the combining marks. Matching only: names are always SHOWN as written,
// and the "same name" check in searchable() keeps SQL Server's accent-sensitive comparison.
// ExerciseSearch.java#fold is the same three steps.
const MARKS = /\p{M}/gu;
export function foldForSearch(text) {
  return text.toLowerCase().normalize('NFD').replace(MARKS, '');
}
