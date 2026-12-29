// Refresh every query under a key that this device holds, after a write that changed them, fetched now even when
// nobody is looking at it: CANCEL, then invalidate, then fetch (why the cancel: useRoutines.js#refreshRoutineLists).
//
// A list restored from this device that no screen has asked for since the app opened has no way to fetch itself.
// `refetchType: 'all'` tried anyway and failed, twice more after a second and two seconds, and Add on a shared link
// just opened waited those three seconds before its copy came up. Such a list is left marked as old, and is read
// again by the first screen that asks for it.
export async function refreshLists(queryClient, queryKey) {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
  await queryClient.refetchQueries({ queryKey, predicate: (query) => typeof query.options.queryFn === 'function' });
}
