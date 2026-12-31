// Single source of truth for every TanStack Query key in the app. Keys are NEVER written
// inline at a call site -- always through this factory -- so a key used by a `useQuery` and
// the key an invalidation targets after a mutation can never silently drift apart or collide
// (see the "incomplete cache invalidation" risk in the plan).
//
// Convention: account-shared resources (exercise catalog, tag vocabulary) have NO personId in
// their key, so every person/component reads the one shared cache entry -- the catalog is
// fetched once, not per person. Everything else is scoped by personId (and, where relevant, by
// the session/exercise it belongs to) so switching people reads a different entry and Person
// A's data can never render under Person B.
// The keys below whose second part is a person's id: what this device keeps of that person.
export const PERSON_KEYS = new Set([
  'live-session', 'person-exercises', 'history', 'history-window', 'routines', 'programs', 'routine-update', 'program-update',
  'routine-report', 'check-ins', 'body-weights', 'exercise-summary', 'custom-fields',
]);

export const queryKeys = {
  // Account-shared (no personId).
  exercises: () => ['exercises'],
  tags: () => ['tags'],
  // Account-shared, like exercises and tags -- no personId. Owner-only on the server
  // (MANAGE_LOGINS), so every read of it is gated on isOwner at the call site.
  accountLogins: () => ['account-logins'],
  // Account-shared for the same reason: it is a list ABOUT people rather than one person's data,
  // and every viewer of it sees the same server-filtered set. The weeks window is part of the key
  // because it changes the numbers in every row.
  roster: (weeks) => ['roster', weeks],
  // Billing belongs to the household, not to whoever is currently selected -- one subscription
  // per account, so this is one of the few reads that legitimately has no personId.
  subscription: () => ['subscription'],
  // What the app's store sells here, with the store's own prices (hooks/useStoreCatalog). Household-
  // and person-independent: the same products for everyone on this device.
  storeCatalog: (store) => ['store-catalog', store],
  // The signed-in LOGIN's own ways in (password? Apple? Google?). Neither per person nor per
  // household: it belongs to the credential. Keyed by user id so two members on one device never
  // read each other's (the cache is reset on every sign-in anyway).
  signInMethods: (userId) => ['sign-in-methods', userId],
  // An email change waiting for its code (Profile's Change email). Live only, never warmed.
  pendingEmailChange: (userId) => ['pending-email-change', userId],
  // The household's AI connections as THIS login may see them (its own, the owner's view of
  // everyone's, and the ones that include this login's person). Live only: not warmed for
  // offline, and the cache is reset on every sign-in, so one login never reads another's.
  aiConnections: () => ['ai-connections'],
  // Whether this login hears from its trainer (App settings). The login's own, like the list above.
  trainerMessages: () => ['trainer-messages'],
  // One AI app's sign-in request, for the /connect consent page.
  aiConnectRequest: (request) => ['ai-connect-request', request],
  // Following a family routine on your own phone (phase 6): one running group (the Follow page's
  // live read, never kept once the page is gone), and the household's running groups (Join).
  // What a pasted YouTube link would play (OwnExerciseVideoForm). Kept only while the form is open.
  videoLookup: (link) => ['video-lookup', link],
  routineGroup: (groupKey) => ['routine-group', groupKey],
  liveRoutineGroups: () => ['routine-groups', 'live'],

  // Per-person.
  liveSession: (personId) => ['live-session', personId],
  personExercises: (personId) => ['person-exercises', personId],
  history: (personId) => ['history', personId],
  // What the Free-tier window is hiding from this person. Its own key rather than a field on
  // `history`, because PRs and Trends ask the same question without reading the history list.
  historyWindow: (personId) => ['history-window', personId],
  // Prefix forms of the two above, across EVERY person: for the writes that change what everyone's
  // History says at once -- renaming an exercise (History carries names, and exercises are
  // household-wide) and a plan change (the Free window clamps every person).
  historyForEveryone: () => ['history'],
  historyWindowForEveryone: () => ['history-window'],
  routines: (personId) => ['routines', personId],
  // Every person's list at once: a family routine is on everyone's list, so saving, deleting or
  // reordering a routine refreshes all of them (useRoutines' refetch).
  routinesForEveryone: () => ['routines'],
  // A person's programs and what they did in each. The routines in them are in `routines`.
  programs: (personId) => ['programs', personId],
  programsForEveryone: () => ['programs'],
  // What the creator changed since this person's copy was made (the "updated this routine" sheet).
  routineUpdate: (personId, routineId) => ['routine-update', personId, routineId],
  programUpdate: (personId, programId) => ['program-update', personId, programId],
  // A shared routine by its link's code (Duet loop 2): the same for everyone who opens it, so no
  // person or household in the key. Cached like any read, so a link opened once opens offline.
  sharedRoutine: (code) => ['shared-routine', code],
  sharedProgram: (code) => ['shared-program', code],
  // Explore: the same for every signed-in login on every plan. Warmed for offline (offlineCacheWarm).
  gallery: () => ['gallery'],
  // One routine's report (phase 1d): times done, who, average length, each step over time. The
  // prefix form is what ending a run invalidates, since the run's routine may not be known then.
  routineReport: (personId, routineId) => ['routine-report', personId, routineId],
  routineReportsFor: (personId) => ['routine-report', personId],
  // Per person, like every other read about one person's training. What a caller SEES under
  // this key depends on who they are -- a trainer's private notes are filtered out server-side
  // for the client they are about -- so it must be reset on an auth change like everything else.
  checkIns: (personId) => ['check-ins', personId],
  // An adult's body weight, on its own page. Only this person and whoever may log for them can ask for it.
  bodyWeights: (personId) => ['body-weights', personId],
  // No keys for the PRs board or Trends: both are derived on the device from `history`
  // (hooks/useStatsFromHistory.js). A persisted cache written before that still holds entries under
  // the old 'prs' / 'trends-overview' / 'exercise-trend' / 'exercise-records' keys; nothing reads
  // them, and TanStack's gcTime drops them.

  // Per-person exercise detail. sessionId is normalized to null so "no live session yet" is a
  // single stable key rather than one keyed on undefined.
  exerciseSummary: (personId, exerciseId, sessionId) => ['exercise-summary', personId, exerciseId, sessionId ?? null],
  sessionSets: (sessionId, exerciseId) => ['session-sets', sessionId ?? null, exerciseId],
  customFields: (personId, exerciseId) => ['custom-fields', personId, exerciseId],
  sessionExerciseNote: (sessionId, exerciseId) => ['session-exercise-note', sessionId ?? null, exerciseId],
};
