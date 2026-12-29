import { useEffect, useRef } from 'react';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { useUI } from '../context/UIContext';
import { takeBack } from '../lib/outboxPersistence';
import { DELETE_SET_MUTATION_KEY, EDIT_SET_MUTATION_KEY, READ_ONLY_PERSON } from '../lib/queryClient';

// Long enough to read after looking back at the device: it says something is not as it was left.
const NOTICE_MS = 8000;

// Says so, once, when a correction to a set could not be saved because the set is gone: it was deleted
// on another device while this one was offline (or a beat earlier). The write itself ends there, as it
// must (queryClient.js, EDIT_SET's 404 returns null), and the banner went on to "All caught up." over a
// change that was lost (Duet, 2026-12-25).
//
// It reads the write's own outcome, so it is one path in every connectivity mode: only a server that
// answered can say the set is gone.
//
// The same for an edit or delete the server REFUSED because this login may only look at that person: a
// member's, or an assistant's on the account holder, queued before their access changed or by a version
// that still offered it. It is taken out of the queue and said once. Left there it could never land, and
// "1 change waiting to sync" stood until someone found Discard (regression, 2026-12-26). Nothing is lost:
// the set is on the server as it was. A refused CREATE is not dropped, because it is the only copy.
const CHANGE_KEYS = new Set([EDIT_SET_MUTATION_KEY[0], DELETE_SET_MUTATION_KEY[0]]);

export function useLostEditNotice() {
  const queryClient = useQueryClient();
  const { showToast } = useUI();
  const recentRef = useRef({ at: 0, count: 0 });

  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (
          event.type === 'updated' &&
          event.action?.type === 'error' &&
          event.action.error?.code === READ_ONLY_PERSON &&
          CHANGE_KEYS.has(event.mutation.options.mutationKey?.[0])
        ) {
          const { mutation } = event;
          const { message } = event.action.error;
          notifyManager.schedule(() => {
            takeBack(queryClient, [mutation]);
            showToast(`${message} That change wasn’t saved.`, { tone: 'info', durationMs: NOTICE_MS });
          });
          return;
        }
        if (event.type !== 'updated' || event.action?.type !== 'success' || event.action.data !== null) return;
        if (event.mutation.options.mutationKey?.[0] !== EDIT_SET_MUTATION_KEY[0]) return;
        const now = Date.now();
        const count = now - recentRef.current.at < NOTICE_MS ? recentRef.current.count + 1 : 1;
        recentRef.current = { at: now, count };
        const { exerciseName } = event.mutation.state.variables ?? {};
        // Deferred: a cache event can fire during another component's render (useSessionEntries.js).
        notifyManager.schedule(() =>
          showToast(
            count > 1
              ? `${count} changes weren’t saved. Those sets were deleted on another device.`
              : `${exerciseName ? `That ${exerciseName} set` : 'That set'} was deleted on another device, so your change wasn’t saved.`,
            { tone: 'info', durationMs: NOTICE_MS },
          ),
        );
      }),
    [queryClient, showToast],
  );
}
