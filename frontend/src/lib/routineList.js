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
  const list = await listRoutines(personId);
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
