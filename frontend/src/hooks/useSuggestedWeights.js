import { useAuth } from '../context/AuthContext';

// Whether Log offers this person a little more once they hit their target (V192). The server decides, on
// each person in the /me people list, so the answer is there on a cold offline boot. Missing means a
// snapshot from before it existed: off, since a trainer's client must not see one until the trainer says so.
export function useSuggestedWeights(personId) {
  const { people } = useAuth();
  return people.find((p) => p.id === personId)?.suggestWeights === true;
}
