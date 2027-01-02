const SUFFIX = /^(.+?) \(copy(?: (\d+))?\)$/;
const MAX = 200;

// "Push Day (copy)", then "(copy 2)": the first one not taken, as the server names a routine's (RoutineService#copyName).
export function copyName(name, taken) {
  const base = SUFFIX.exec(name)?.[1] ?? name;
  const has = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; ; n += 1) {
    const tail = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const candidate = base.slice(0, MAX - tail.length).trimEnd() + tail;
    if (!has.has(candidate.toLowerCase())) return candidate;
  }
}
