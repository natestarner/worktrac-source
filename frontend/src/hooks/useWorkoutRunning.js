import { useAuth } from '../context/AuthContext';
import { useLivePeople } from './useLiveSession';

const NOBODY = [];

// Whether anyone in this household is in the middle of a workout, by the same answer as the green dots.
export function useWorkoutRunning() {
  const { people } = useAuth();
  return useLivePeople((people ?? NOBODY).map((p) => p.id)).size > 0;
}
