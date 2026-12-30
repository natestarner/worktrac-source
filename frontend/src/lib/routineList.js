import { queryKeys } from '../api/queryKeys';
import { listRoutines } from '../api/routines';
import { KEEP_STEP_CHOICE_MUTATION_KEY, RAISE_TARGET_MUTATION_KEY } from './queryClient';
import { showStepChoice } from './stepChoice';
import { showRaisedTarget } from './raiseTarget';

// The ONE fetcher for queryKeys.routines -- useRoutines and offlineCacheWarm both use it, for liveSession.js's
// reason: whichever set the query's options last is the one that runs.
//
// ⚠️ An answer asked for before a queued choice or target reached the server doesn't know about it, and taken as
// it is it put the old one back. Somebody who picked their alternative and started straight away on a slow
// connection was given the routine's own exercise (lower, 2026-12-27). So what is still queued goes on top, in
// the order it was queued; once a write lands, queryClient.js#refreshRoutinesOf drops any answer older than it.
//
// Not a connectivity branch: one code path, and it only ever runs on an answer the server gave.
export async function fetchRoutines(client, personId) {
  return withQueued(client, personId, await listRoutines(personId));
}

// The answer to a save, put in the list the moment it lands: until the list was fetched again it held the routine
// from before, so editing it again straight away opened that version, and saving it would have put the old steps
// back. In its own place, or on top when it is new, as the server lists it.
//
// The answer leaves out what the list works out over all of it (RoutineService#single), so those stay as held.
const LISTED_ONLY = ['assignedByName', 'managedByName', 'timesDone', 'lastDoneAt', 'lastRunKey', 'lastTogether', 'sourceShareCode', 'updateAvailable'];
export function showSavedRoutine(client, personId, saved) {
  client.setQueryData(queryKeys.routines(personId), (list) => {
    if (!list) return list;
    const held = list.find((routine) => routine.id === saved.id);
    if (!held) return withQueued(client, personId, [saved, ...list]);
    const kept = Object.fromEntries(LISTED_ONLY.map((field) => [field, held[field]]));
    return withQueued(client, personId, list.map((routine) => (routine === held ? { ...saved, ...kept } : routine)));
  });
}

function withQueued(client, personId, list) {
  return queuedFor(client, personId).reduce((shown, { mutationKey, variables }) => mutationKey === KEEP_STEP_CHOICE_MUTATION_KEY[0]
    ? showStepChoice(shown, variables)
    : showRaisedTarget(shown, variables), list);
}

function queuedFor(client, personId) {
  return client.getMutationCache().getAll()
    .filter(({ state }) => state.status === 'pending' && String(state.variables?.personId) === String(personId))
    .map(({ options, state }) => ({ mutationKey: options.mutationKey?.[0], variables: state.variables }))
    .filter(({ mutationKey }) => mutationKey === KEEP_STEP_CHOICE_MUTATION_KEY[0] || mutationKey === RAISE_TARGET_MUTATION_KEY[0]);
}
