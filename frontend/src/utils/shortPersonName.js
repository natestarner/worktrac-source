// The shortest name that says which person it is: the first name, or more of the name when someone
// else on the account shares it ("Log set for Sam C." beside Sam R.; Duet, 2026-12-25). A family's two
// Sams, or a trainer's, are told apart by the last initial, and by the whole name when that is the
// same too.
export function shortPersonName(person, people) {
  const name = person?.name?.trim();
  if (!name) return null;
  const others = (people ?? []).filter((p) => p.id !== person.id).map((p) => (p.name ?? '').trim());
  const short = [firstName(name), withInitial(name)].find((candidate, i) =>
    others.every((other) => !same(candidate, i === 0 ? firstName(other) : withInitial(other))),
  );
  return short ?? name;
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const firstName = (name) => name.split(/\s+/)[0];

function withInitial(name) {
  const parts = name.split(/\s+/);
  return parts.length < 2 ? name : `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}
