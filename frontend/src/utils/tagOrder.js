// The one order tags are listed in: natural ("Week 2" before "Week 10"), case and accents ignored,
// as people read a list. The server's ORDER BY sorts as text (0, 1, 10, 11 ... 2: Duet,
// 2026-12-18), so every list of tags on screen sorts through this.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareTagNames(a, b) {
  return collator.compare(a.name, b.name);
}
