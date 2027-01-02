import { useAuth } from '../context/AuthContext';
import { useAccountAccess } from './useAccountAccess';

// Somebody's name when they aren't whoever is signed in, else null: for a screen that would say "your" about what is
// theirs (Nate, 2027-01-01: a trainer making a client's program read "Your routines").
export function useSomebodyElse(personId) {
  const { people } = useAuth();
  const { selfPersonId } = useAccountAccess();
  const person = (people ?? []).find((p) => String(p.id) === String(personId));
  return person && !isOwnPerson(person, selfPersonId) ? person.name : null;
}

// An owner's login names no person: theirs is the household's first.
export function isOwnPerson(person, selfPersonId) {
  return selfPersonId == null ? person.isPrimary !== false : String(selfPersonId) === String(person.id);
}
