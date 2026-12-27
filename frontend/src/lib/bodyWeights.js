import { SAVE_BODY_WEIGHT_MUTATION_KEY, dispatchDurableWrite } from './queryClient';

// A day's weight saved, changed or (no `weight`) removed: one queued write in every condition. Nothing is patched
// here. The page reads the queue over the list it holds (withWrites), so a list fetched while this waits can't
// hide it, and one saved before the list was ever here still shows.
export function saveBodyWeight(client, { personId, date, weight = null, unit = null }) {
  dispatchDurableWrite(client, SAVE_BODY_WEIGHT_MUTATION_KEY, { personId, date, weight, unit });
}
