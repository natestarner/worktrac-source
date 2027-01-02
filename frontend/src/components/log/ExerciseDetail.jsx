import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useHistoryWithSavedSets } from '../../hooks/useHistoryWithSavedSets';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useStepperIncrements } from '../../hooks/useStepperIncrements';
import { useSuggestedWeights } from '../../hooks/useSuggestedWeights';
import { useDurableMutation } from '../../hooks/useDurableMutation';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { patchExerciseRow } from '../../hooks/useExercises';
import { queryKeys } from '../../api/queryKeys';
import { isTempExerciseId, resolveExerciseId } from '../../lib/exerciseIdMap';
import { isAssistedLoad, isBodyweightLoad, weightLabel } from '../../utils/exerciseLoad';
import { newId } from '../../utils/id';
import { getExerciseSummary } from '../../api/stats';
import { listSessionSets } from '../../api/sets';
import { listCustomFields, removeExercise } from '../../api/exercises';
import { getSessionExerciseNote } from '../../api/notes';
import {
  DELETE_SET_MUTATION_KEY,
  FAVORITE_MUTATION_KEY,
  LOG_SET_MUTATION_KEY,
  isDeleteQueuedFor,
  isUnsyncedWrite,
} from '../../lib/queryClient';
import { deleteQueuedSet, patchSessionSets, withQueuedChanges } from '../../lib/offlineSetEdits';
import { isSessionEnded } from '../../lib/endedSessions';
import { hasUsedWarmups, noteWarmupUsed } from '../../lib/warmupHint';
import { markWarmup } from '../../lib/warmupMark';
import { isQueuedSetOf, isSetOfExercise } from '../../lib/queuedSetOf';
import {
  comparableValue,
  computePrefillDraft,
  convertWeight,
  distanceMeasure,
  epley,
  isBodyweightReps,
  isWorkingSet,
  warmupsAsSets,
  prefillWithTarget,
  targetIn,
  setHasNumbers,
  speedMeasure,
} from '../../utils/formulas';
import { isCertainFirstEver, setPrTypes, startingMarkText, summaryConfirmsNeverLogged, summaryConfirmsNoneEarlier } from '../../utils/prDetection';
import { withGains } from '../../utils/prCard';
import {
  canTakeVolumeRecord,
  captionVolumeKind,
  crossesSessionVolume,
  formatVolume,
  latchedVolume,
  mergeVolumeKinds,
  priorSessionVolume,
  sessionVolume,
  volumeKindOf,
} from '../../utils/sessionVolume';
import { buildHistoryPrFlags, liveSessionPrFlagKey } from '../../utils/historyPrFlags';
import { platesForWeight, showsPlates } from '../../utils/plates';
import { resolveRestTargetSeconds } from '../../utils/restTarget';
import { suggestTarget, suggestionGain, suggestionLabel } from '../../utils/suggestedTarget';
import {
  deriveExerciseSummaryFromHistory,
  effectiveBodyweightReps,
  effectiveDistanceBests,
  isBeforePast,
  lastKnownNumbers,
  lastWarmup,
  startingSession,
  startingSets,
  mergeBestWithHistory,
  mergeBestVolumeSessionWithHistory,
  mergeBestWithLocalSets,
  mergeHeaviestWithLocalSets,
  mergeLastSessionWithHistory,
  mergePriorWithHistory,
} from '../../utils/exerciseSummaryFromHistory';
import { deviceTimeZone, editedWorkoutDay, formatDateLabel, formatRestTime, formatTime, isToday, MIN_HOLD_SECONDS, toLocalDateStr } from '../../utils/datetime';
import {
  DISTANCE_MAX,
  METERS,
  convertDistance,
  defaultDistanceUnit,
  distanceLabel,
  formatDistance,
  formatDistanceNumber,
  formatPace,
  hasDistance,
  isImplausiblePace,
  paceParts,
  paceRecordName,
  paceWord,
  stepDistance,
} from '../../utils/distance';
import { bestTodayHint } from '../../utils/bestToday';
import { bestInUnit, distancePrHint } from '../../utils/distancePrHint';
import { formatSetSpaced, formatTarget, sameTarget } from '../../utils/formatSet';
import { openingTarget } from '../../utils/planTargets';
import { formatStepTarget, setsLabel, targetForNextSet } from '../../utils/timedSteps';
import CappedSetPills from './CappedSetPills';
import { openSetRow } from './openSetRow';
import { setRowKey } from '../../lib/setIdMap';
import { shortPersonName } from '../../utils/shortPersonName';
import { withFavorite } from '../../utils/favoriteRows';
import LastWorkoutNote from './LastWorkoutNote';
import SetNumber from './SetNumber';
import WeightRepsStepper from './WeightRepsStepper';
import { FIELD_LIMITS, clampWeight } from '../../utils/fieldLimits';
import { EMPTIED, leaveNumberBox } from '../../utils/typedNumber';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import CustomFieldEditorModal from '../shared/CustomFieldEditorModal';
import ConfigureExerciseModal from '../shared/ConfigureExerciseModal';
import EditSetModal from '../shared/EditSetModal';
import ExerciseNoteModal from '../shared/ExerciseNoteModal';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import {
  IconArrowUp,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconNote,
  IconClipboardList,
  IconPencil,
  IconPin,
  IconSliders,
  IconStop,
  IconTimer,
  IconStar,
  IconStarFilled,
  IconSwap,
  IconPlay,
  IconTrash,
} from '../shared/icons';
import Skeleton from '../shared/Skeleton';
import PrBadge, { est1rmLabelForSet, prBadgeLabel, prBadgeTitle } from '../shared/PrBadge';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';
import { exerciseMuscles } from '../../utils/muscles';
import ExerciseAboutStrip from '../exercise/ExerciseAboutStrip';
import ExerciseAboutSheet from '../exercise/ExerciseAboutSheet';
import OwnExerciseAboutSheet from '../exercise/OwnExerciseAboutSheet';
import { emptyWeightHint } from '../../utils/exerciseEquipment';
import { mayDescribeExercise } from '../../utils/exerciseOwnership';
import ExerciseThumb from '../shared/ExerciseThumb';
import { useMuscleMap } from '../../hooks/useMuscleMap';
import { useHeldDuringTap } from '../../hooks/useHeldDuringTap';
import ExerciseVideoSheet from '../exercise/ExerciseVideoSheet';

// How far from a record the nudge under the steppers is still worth showing. Past this it stops
// being encouragement and becomes a reminder of how far off you are -- and it would be on screen
// for every warm-up set of every exercise. See `prHint`.
const MAX_HINT_REPS = 3;
const MAX_HINT_SECONDS = 20;

// A name past this many letters is drawn a size smaller (index.css, .exercise-detail-top--long).
const LONG_NAME = 18;
// And past this many, smaller again: three lines instead of four or five on a 320px phone.
const LONGEST_NAME = 36;

// 4-inch iPhones: with the empty summary cards over it, Log set would start under the tab bar.
const SMALLEST_PHONE = '(max-width: 374px) and (max-height: 600px)';

// How long the log button says "Set 3 logged" (showLogged).
const LOGGED_MS = 1100;

function distancePairSize(distanceText, seconds) {
  const hours = seconds >= 3600;
  if (distanceText.length > (hours ? 5 : 6)) return ' has-longest';
  if (hours) return ' has-hours';
  return distanceText.length > 4 ? ' has-long' : '';
}

// The button of a past workout being edited: "Add set to Mon, Dec 28", or "Add set to 6:30 PM workout" for one of
// today. Phones leave out the last word there (index.css), where it would be cut off.
function AddSetTo({ startedAt }) {
  if (!isToday(startedAt)) return `Add set to ${editedWorkoutDay(startedAt)}`;
  return (
    <>
      Add set to {formatTime(startedAt)}
      <span className="log-set-label-last"> workout</span>
    </>
  );
}

export default function ExerciseDetail({
  exercise,
  personId,
  tags = [],
  onPersonalizationChanged,
  editingSessionId,
  // When the past workout being edited began, or null for today's: "Last time" is the workout before it.
  editingStartedAt = null,
  // The day a past workout's sets land on ("Thursday, Dec 24"), said under Log set; null when live.
  liveSession: liveSessionAbove,
  refetchLiveSession,
  // Where to go once this exercise is deleted (back to where it was opened from). The "← Log" link
  // itself is LogTab's, so it
  // can sit above the routine card (see LogTab.jsx).
  onBack,
  // The routine exercise being followed at this position, when a routine is running -- carrying
  // whatever the trainer prescribed. Null the rest of the time.
  prescribed = null,
  // Whether that routine is a TIMED one (phase 3): then the Target line also shows the step's time,
  // the rest after it and its step note. `prescribedRestSeconds` is that rest, 0 for none.
  prescribedTimed = false,
  // The step's note in a self-paced routine, which everyone doing the step sees. Read only here: it is the
  // routine's, changed in its builder.
  stepNote = null,
  prescribedRestSeconds = 0,
  // The routine run this set belongs to (phase 1d), or null: { key, routineId, routineName,
  // startedAt, stepId }. Carried on the set's own durable variables, so a set queued offline still
  // opens or joins its run when it lands.
  routineRun = null,
  // What this person aims for here in a self-paced routine (timedSteps.js#stepTarget), or null, and how many
  // sets they have logged at this step of this run. The next set starts from its target, and the target is
  // the summary card's first page.
  target = null,
  targetSetsLogged = 0,
  // Moves that target ({ weight, reps, unit } from, to): a suggested weight taken, or its Undo. Null when
  // this login can't.
  onRaiseTarget = null,
  weekPlanned = false,
  // At a step in the routine's warm-up: a set logged here is a warm-up from the start, and starts from last
  // time's warm-ups. A tap on its number takes the mark off, as on any other set.
  warmingUp = false,
  // Optional: called with a set's row when it is deleted, so its routine step can count one fewer.
  onSetDeleted,
  // A logged set marked as a warm-up, or not one after all: (set, warmup).
  onSetMarked,
  // Optional: called once per set logged here, after the write is dispatched. LogTab uses it to
  // mark the routine step the set was logged at.
  onSetLogged,
  // False between the exercises of a superset or circuit: a set there starts no rest, and ends one still
  // running, since the next round is on.
  restsAfterSet = true,
  // { primary, secondary } muscle codes from the exercise's catalog row (see `muscles` below).
  muscles: musclesProp,
  // { insteadOf, onOpen } at a step of the running routine, else null: Swap beside the muscles, and the
  // routine's own exercise under the name when this one stands in for it.
  swap = null,
  // The exercise's how-to video (utils/exerciseVideo.js), looked up from the catalog row by
  // LogTab like the muscles; null for no video.
  video = null,
  // 'external' | 'bodyweight' from the CATALOG row (LogTab looks it up, like muscles): how the
  // weight box is labelled and how a first set asks for its weight. utils/exerciseLoad.js.
  loadType = 'external',
  // The exercise's picture key (`imageKey`, utils/exerciseImage.js) from the CATALOG row,
  // looked up by LogTab like the muscles: the person's picker row carries none. Null or absent draws
  // ExerciseThumb's dumbbell.
  imageKey = null,
  // 'pace' | 'speed' | 'split' from the CATALOG row for cardio that takes a distance, else null
  // (utils/distance.js#distanceStyleOf). Like trackingType it varies by exercise, never by connection.
  distanceStyle = null,
}) {
  // Read here as well as handed down: a workout's first set says it saved before the Log page above has drawn again
  // with the new workout's id, and for that frame the set was in neither list (nightly run, 2027-01-01).
  const { session: liveSessionNow } = useLiveSession(personId);
  const liveSession = liveSessionAbove?.id == null && liveSessionNow?.id != null ? liveSessionNow : liveSessionAbove;
  const { account, people } = useAuth();
  const { canWritePerson, isMember } = useAccountAccess();
  const canWrite = canWritePerson(personId);
  const [warmupsUsed, setWarmupsUsed] = useState(() => hasUsedWarmups(account?.id));
  // The account-wide muscle highlighter switch: the strip's thumbnail and the About sheet's diagram.
  const muscleMap = useMuscleMap();
  const activePersonFirstName = people.length >= 2 ? shortPersonName(people.find((p) => p.id === personId), people) : null;
  const setsHeading = editingSessionId ? 'Sets in this workout' : 'This workout';
  // The Target line, for a TIMED routine followed here rather than in the player:
  // "6:00 · 135 lb × 10 · rest 1:00 · Easy pace" (timedSteps.js#formatStepTarget).
  const targetLabel =
    [
      formatStepTarget(targetIn(prescribed, account?.defaultUnit), { timed: prescribedTimed, restSeconds: prescribedRestSeconds, exercise: { loadType } }),
      prescribedTimed ? prescribed?.note?.trim() : null,
    ]
      .filter(Boolean)
      .join(' · ') || null;
  const {
    weightDraft,
    repsDraft,
    durationDraft,
    distanceDraft,
    distanceUnitDraft,
    holdStartedAt,
    draftExerciseId,
    draftSetCount,
    draftSource,
    setDraft,
    setHoldStartedAt,
    setRestTimer,
    // Per-person, per-exercise churn backstop for the session-volume celebration. See
    // PERSON_DEFAULTS.volumePrCelebrated -- the crossing test is the mechanism; this only stops a
    // re-fire if displaySets ever churns mid-drain.
    volumePrCelebrated,
    recordVolumePrCelebrated,
    clearVolumePrCelebrated,
    hasLogged,
    recordHasLogged,
    bodyFigure,
    setBodyFigure,
  } = useAppState();
  // holdTimers is defaulted because it is read during RENDER: a context missing it would throw
  // mid-render, and a render-time throw has to be contained rather than allowed to white-screen the
  // log screen. The handlers below aren't defaulted -- they only run on a tap, where a missing one
  // should fail loudly rather than silently do nothing.
  const {
    showCelebration,
    showToast,
    startRestTimer,
    clearRestTimer,
    restTimers = {},
    setRestNext,
    openConfirm,
    holdTimers = {},
    startHoldTimer,
    stopHoldTimer,
  } = useUI();
  const timedPlay = useTimedPlay();
  const queryClient = useQueryClient();
  // The one Tier-3 write this screen owns (deleting the exercise itself). Everything else here is
  // durable and goes through the outbox; ConfigureExerciseModal has its own instance for the
  // rename/tags/fields it owns. See handleRequestDelete for why the gate has to wrap the CONFIRM
  // callback rather than the button.
  const deleteExercise = useGatedMutation({
    offlineMessage: 'Deleting needs a connection.',
    errorMessage: "Couldn't delete that exercise. Try again.",
    showServerMessage: true, // "Band Row is in Band Day. Take it out there first."
  });

  // The one flag that decides what this screen measures. exercise.trackingType has shipped to the
  // client on both ExerciseDto and PersonExerciseDto since V6 -- it was simply never read.
  //
  // NOT a connectivity branch: this varies by exercise, not by network state, so it does not belong
  // on resilience.md's register of sanctioned divergences.
  const isDuration = exercise.trackingType === 'duration';

  const contextSessionId = editingSessionId || liveSession?.id || null;
  // When the sets on screen were done: a best set while editing a past workout is that day's, not today's.
  const setsStartedAt = editingStartedAt ?? liveSession?.startedAt;

  const [editingCustomField, setEditingCustomField] = useState(null);
  const [showConfigureModal, setShowConfigureModal] = useState(false);
  const [editingSet, setEditingSet] = useState(null);
  const [justAddedSetId, setJustAddedSetId] = useState(null);
  // { exerciseId, setNumber, words } for the second after a set is logged. Held with its exercise, so moving
  // on right after logging never shows the last exercise's set on the next one's button.
  const [justLogged, setJustLogged] = useState(null);
  const loggedTimer = useRef(null);
  useEffect(() => () => clearTimeout(loggedTimer.current), []);
  const loggedNow = justLogged && justLogged.exerciseId === exercise.id ? justLogged : null;
  const [showSessionNoteModal, setShowSessionNoteModal] = useState(false);
  // false, or 'about' / 'video' -- which strip button opened it (the play button scrolls to the video).
  const [showAboutSheet, setShowAboutSheet] = useState(false);
  // "Muscles worked" lives on the CATALOG row only (ExerciseDto), not on the person's picker row
  // that `exercise` usually is, so LogTab (which holds the catalog) looks it up by id and passes it
  // in. Without the prop, whatever the row itself carries -- exerciseMuscles() answers empty lists
  // for a custom exercise, a temp row created offline, or a catalog cached before the fields existed.
  const muscles = musclesProp ?? exerciseMuscles(exercise);
  // What ExerciseThumb reads: the catalog row's key when LogTab found one, else whatever the row on
  // screen carries (a catalog row opened from search already has it).
  const exercisePicture = { name: exercise.name, imageKey: imageKey ?? exercise.imageKey ?? null };
  const [showDurationPicker, setShowDurationPicker] = useState(false);
  // Which session the "Last time" card shows: 'last' or 'bestVolume'. Stamped with the exercise it
  // was chosen on, because the routine strip swaps `exercise` without remounting this component --
  // a choice made on bench must not carry over to rows. Plain local state is enough: it is a
  // display choice for the screen in view, and every exercise opens on "Last time".
  const [lastCardView, setLastCardView] = useState({ place: null, view: null });
  // On the smallest phones a brand-new exercise shows no summary cards until its first set. Asked once: Safari's
  // toolbar changes the height while scrolling, and the cards must not come and go with it.
  const [roomOnlyForLogSet] = useState(() => window.matchMedia?.(SMALLEST_PHONE)?.matches === true);
  // The exercise whose first workout this is, as the server confirmed at its first set. Held because the
  // summary is asked again the moment that set lands, and the next one can be logged before it answers.
  const [firstWorkoutOf, setFirstWorkoutOf] = useState(null);
  // Resolvers for handleLogSet's tap-ack promise, keyed by tempId -- see logSetMutation's
  // onMutate below.
  const logAckResolvers = useRef(new Map());

  const defaultUnit = account?.defaultUnit || 'lb';

  // All four reads are keyed on personId (directly, or via the person-scoped session id), so
  // switching people can never surface the previous person's summary/sets/fields/note. Combined
  // with the key={personId} remount at the LogTab call site, both the fetched data AND the local
  // component state above are isolated per person.
  const summaryQuery = useQuery({
    queryKey: queryKeys.exerciseSummary(personId, exercise.id, contextSessionId),
    queryFn: () => getExerciseSummary(personId, exercise.id, contextSessionId || undefined),
    enabled: !!personId && !!exercise.id,
    // contextSessionId collapses to null both "before this person has ever logged anything" and
    // "after their live session just ended" -- two points in time with genuinely different
    // summaries sharing the same cache key. staleTime 0 means a remount always revalidates in the
    // background (the cached value still paints instantly; the RefreshIndicator covers the gap)
    // instead of ever serving a same-key-but-stale answer here.
    staleTime: 0,
  });
  const sessionSetsQuery = useQuery({
    queryKey: queryKeys.sessionSets(contextSessionId, exercise.id),
    queryFn: async () => withQueuedChanges(queryClient, await listSessionSets(contextSessionId, exercise.id)),
    enabled: !!contextSessionId && !!exercise.id,
  });
  const customFieldsQuery = useQuery({
    queryKey: queryKeys.customFields(personId, exercise.id),
    queryFn: () => listCustomFields(personId, exercise.id),
    enabled: !!personId && !!exercise.id,
  });
  const sessionNoteQuery = useQuery({
    queryKey: queryKeys.sessionExerciseNote(contextSessionId, exercise.id),
    queryFn: () => getSessionExerciseNote(contextSessionId, exercise.id),
    enabled: !!contextSessionId && !!exercise.id,
  });

  // Offline/lie-fi fallback for the "Last time"/"Best est. 1RM" card: reads the already-warmed
  // history cache (see offlineCacheWarm.js) instead of a network round trip. Unpaginated history
  // makes this the SAME answer the server would give, not an approximation -- see
  // exerciseSummaryFromHistory.js. `history` is the same cache the Log tab already reads for
  // this person, so this is never a new request.
  //
  // `historyWithSaved` also holds sets saved since History was last fetched, so a refresh that failed
  // cannot leave this card a workout behind (useHistoryWithSavedSets.js).
  const { history, historyWithSaved, loading: historyLoading } = useHistoryWithSavedSets(
    personId,
    exercise.id,
    contextSessionId,
  );
  const derivedSummary = useMemo(
    // historyLoading gates this to avoid a false "No sets yet"/"No PR yet" flash from an empty
    // [] default before history's own first fetch has actually resolved (online or offline).
    // liveSession?.startedAt is what lets the offline fallback exclude the CURRENT session from
    // bestSessionVolume without a session id -- onMutate seeds the provisional session with a
    // real startedAt even while its id is still null. See exerciseSummaryFromHistory.js.
    () =>
      historyLoading
        ? null
        : deriveExerciseSummaryFromHistory(historyWithSaved, exercise.id, contextSessionId, liveSession?.startedAt, editingStartedAt),
    [historyWithSaved, historyLoading, exercise.id, contextSessionId, liveSession?.startedAt, editingStartedAt],
  );

  // Prefer the derived value once the live query has definitively given up -- paused (hard
  // offline/manual pin, never even attempts) or errored (lie-fi: the fetch IS attempted since
  // navigator.onLine is true, but the backend is unreachable, so it fails and -- with this
  // client's default retry: 2 -- eventually settles into isError). Gating on isPaused alone
  // would miss lie-fi entirely, since TanStack Query only pauses a fetch when onlineManager
  // reports offline; it does not pause a fetch that's failing for a different reason.
  // Deliberately NOT falling back just because data is merely absent (isLoading, still
  // in-flight/retrying) -- a slow-but-eventually-successful request, or one hanging against a
  // down-but-not-yet-timed-out backend, should still show its normal loading state rather than
  // jump to a possibly-stale derived answer.
  //
  // Once stuck, derivedSummary is preferred OVER summaryQuery.data (not just used when data is
  // absent) -- contextSessionId collapses to the same `null` cache key both "before this person
  // has ever logged anything" and "after their live session just ended" (see the comment on
  // summaryQuery above), so a stale cached answer from the FIRST of those two moments can already
  // be sitting under this exact key by the time the second one needs it. `staleTime: 0` means that
  // stale value paints instantly and a background revalidation kicks off to correct it -- fine
  // online (the RefreshIndicator covers the brief gap), but if that revalidation is the one that
  // gets stuck, the stale-but-present answer would otherwise stand forever. `history` doesn't have
  // this collapsed-key problem, so it's the more trustworthy source once the live query can't
  // confirm which of the two moments its cached data actually belongs to.
  //
  // With no answer at all yet, the first failed attempt is enough: Log set waits for its numbers, and
  // the retries can take many seconds.
  const summaryStuck = summaryQuery.isPaused || summaryQuery.isError || (summaryQuery.data == null && summaryQuery.failureCount > 0);
  const summary = summaryStuck
    ? (derivedSummary ?? summaryQuery.data ?? null)
    : (summaryQuery.data ?? null);
  const sessionSets = sessionSetsQuery.data ?? [];
  // A past workout's sets, which this device has never asked for and can't now: History says there are some, so it isn't
  // left looking empty (Nate, 2026-12-31: say so, rather than make History carry each set's id).
  // One added now is all that is known of them: the line stays (SAV-F4).
  const pastSetsNeedSignal = !!editingSessionId && !sessionSetsQuery.isLoading && (sessionSets.some((s) => s.ontoUnread) || sessionSetsQuery.data == null)
    && history.find((s) => s.id === editingSessionId)?.entries.some((e) => e.exerciseId === exercise.id) === true;
  const customFields = customFieldsQuery.data ?? [];
  // Prefix-matches the registered defaults in queryClient.js (SAVE_NOTE_MUTATION_KEY =
  // ['saveNote']), same as logSetMutationKey below -- so this component's own saveNoteMutation
  // state stays isolated per exercise (LogTab doesn't remount ExerciseDetail when a routine
  // advances between exercises), and useMutationState below can filter on the key alone instead
  // of re-checking personId/exerciseId by hand.
  const saveNoteMutationKey = ['saveNote', personId, exercise.id];
  // The READERS of this exercise's queued writes (pendingLiveNote, and unsyncedLogSets through isSetOfExercise) match on the
  // RESOLVED exercise id, not on the raw key. A write queued against a just-created exercise is
  // keyed under its TEMP id, and LogTab moves this screen to the real id the moment the create
  // lands -- while the sets and notes queued behind it are still waiting their turn. Matched on the
  // raw key they stopped being drawn from that moment until each one landed: a blink online at
  // lower's speed, and for a whole outage if the connection went again in between
  // (docs/incidents/2026-11-24-new-exercise-sets-vanish-on-reconnect.md). For any exercise with no
  // temp past, resolving is the identity and this matches exactly what the key prefix did.
  // useMutationState re-reads its filters on every render, so the id map being a plain module
  // value is fine here: the create's own success notification is what re-renders this.
  const isForThisExercise = (mutation) =>
    resolveExerciseId(mutation.options.mutationKey?.[2]) === resolveExerciseId(exercise.id);

  // sessionExerciseNote fallback for the same collapsed-null-key gap documented above on
  // summaryQuery/derivedSummary and on pendingBeforeSession below: contextSessionId stays null
  // for this person's ENTIRE offline/lie-fi stretch, not just before their first set -- the
  // placeholder liveSession seeded in logSetMutation.onMutate is deliberately `{ id: null }` so
  // it can never leak into contextSessionId, and the real id only arrives once the
  // create-session round trip actually reaches the server. sessionNoteQuery doesn't even run
  // in that state (enabled: !!contextSessionId), so read the pending SAVE_NOTE mutation's own
  // variables straight from the shared MutationCache instead -- the same technique
  // pendingBeforeSession uses for sets. Only `mode: 'live'` mutations are relevant here; a
  // `mode: 'session'` note (editing a past session) always has a real, already-known
  // editingSessionId and so never hits this gap.
  const pendingLiveNote = useMutationState({
    filters: { mutationKey: ['saveNote', personId], predicate: isForThisExercise },
    select: (mutation) => ({
      status: mutation.state.status,
      // Immutable, app-assigned (see outboxSequence.js) -- unlike submittedAt, never re-stamped
      // by a re-dispatch, so "pick the newest" stays correct across any number of reloads.
      enqueueSeq: mutation.state.variables?.enqueueSeq,
      errorStatus: mutation.state.error?.status,
      mode: mutation.state.variables?.mode,
      note: mutation.state.variables?.note,
    }),
  })
    .filter(
      (m) =>
        m.mode === 'live' &&
        m.status !== 'success' &&
        !(m.status === 'error' && m.errorStatus >= 400 && m.errorStatus < 500),
    )
    .sort((a, b) => (b.enqueueSeq ?? -1) - (a.enqueueSeq ?? -1))[0] ?? null;
  const sessionNote = contextSessionId
    ? sessionNoteQuery.data?.note || null
    : (pendingLiveNote?.note || '').trim()
      ? pendingLiveNote.note
      : null;
  // Skeleton only when there's truly nothing to show yet: no server data, no derivable history,
  // and the summary query hasn't settled (and isn't paused offline, which would never settle).
  const ready = (summary != null || !summaryQuery.isLoading || summaryQuery.isPaused) && !customFieldsQuery.isLoading;

  const refetchCustomFields = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.customFields(personId, exercise.id) });

  const saveNoteMutation = useDurableMutation({ mutationKey: saveNoteMutationKey });

  // Customize (muscles, load type) and the About sheet (picture) hand back the server's row; written into
  // the cached catalog in place (never building it), so the strip, the About sheet and the weight
  // box update without a round trip.
  const patchCatalogRow = (updated) => patchExerciseRow(queryClient, updated);
  // The About sheet's picture is tappable only for whoever may change it.
  const canChangePicture = mayDescribeExercise(exercise, { isMember });
  const AboutSheet = canChangePicture ? OwnExerciseAboutSheet : ExerciseAboutSheet;
  const favoriteMutation = useDurableMutation({ mutationKey: FAVORITE_MUTATION_KEY });

  // Save/clear a session note. Durable + optimistic: the note is written into cache immediately (so
  // it shows offline too) and the idempotent upsert queues and replays on reconnect. A live note that
  // materializes the session before any set is logged is handled server-side on replay (the returned
  // session id drives reconciliation -- see SAVE_NOTE onSettled).
  function handleSaveSessionNote(note) {
    const trimmed = (note || '').trim();
    // Only write optimistically into the query cache when a real session already keys the note.
    // Saving a note while contextSessionId is null (no session has synced yet -- true before the
    // first set of a brand-new workout, and for the rest of an offline/lie-fi stretch even after
    // one) must NOT cache under the null key -- a later, genuinely different session also starts
    // out keyed null, so a stale note there would wrongly bleed into it. `sessionNote` above
    // covers that gap in the meantime via pendingLiveNote; once the session id syncs, SAVE_NOTE's
    // onSettled reconciles the real cache entry from the mutation's returned session id.
    if (contextSessionId) {
      queryClient.setQueryData(
        queryKeys.sessionExerciseNote(contextSessionId, exercise.id),
        trimmed ? { sessionId: contextSessionId, exerciseId: exercise.id, note } : null,
      );
    }
    saveNoteMutation.mutate({
      mode: editingSessionId ? 'session' : 'live',
      personId,
      sessionId: editingSessionId || null,
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      note,
      timeZone: deviceTimeZone(),
    });
    showToast(trimmed ? 'Note saved' : 'Note cleared');
  }

  // Favorite / unfavorite. Durable + optimistic: put the star in this person's list now so it responds
  // instantly (offline included); the idempotent PUT/DELETE replays on reconnect. Their own list only:
  // the catalog is everyone's, and a star left there showed on the next person's screen too.
  function handleToggleFavorite() {
    const next = !exercise.isFavorite;
    queryClient.setQueryData(queryKeys.personExercises(personId), (rows) => withFavorite(rows, exercise, next));
    favoriteMutation.mutate({ personId, exerciseId: exercise.id, exerciseName: exercise.name, favorite: next });
  }

  // Tier-3, and already gated twice before it can be reached: ConfigureExerciseModal routes the
  // entry point through useGatedMutation with `disabled={!online}`, and the Customize button that
  // opens that modal is disabled for a temp id. Neither gate covers the window this handler owns,
  // though -- the actual write happens after the CONFIRM, and UIContext's runConfirm is
  // try/finally with no catch. So connectivity dropping between tapping Delete and confirming (or
  // any 500) rejected into nothing: the dialog closed and the exercise was still there, looking
  // exactly like a delete that worked.
  //
  // `deleteExercise.run` is the same useGatedMutation instance the rest of this screen's Tier-3
  // writes use, so the failure lands on the one error path rather than a try/catch hand-rolled
  // here -- open-coded copies of this with no catch are precisely what that hook was created to
  // remove (see .claude/rules/frontend-core.md). Nothing about the outbox is involved: an exercise
  // delete is not a durable write and never enters the queue.
  function handleRequestDelete() {
    setShowConfigureModal(false);
    openConfirm(
      'Sets already logged for it are kept, but it will no longer appear in your exercise list.',
      deleteExercise.run(async () => {
        await removeExercise(exercise.id);
        if (onPersonalizationChanged) await onPersonalizationChanged();
        onBack();
      }),
      { title: `Delete "${exercise.name}"?` },
    );
  }

  // The just-added stamp is only for the row's first moment, so it goes again once that has passed.
  useEffect(() => {
    if (!justAddedSetId) return;
    const timer = setTimeout(() => setJustAddedSetId(null), 1200);
    return () => clearTimeout(timer);
  }, [justAddedSetId]);

  // Both step sizes are a per-person preference now (App settings -> Plus and minus buttons), read off the /me people
  // list so they survive a cold offline boot in the auth snapshot. The old unit branch here
  // (kg ? 2.5 : 5) is gone: a step size is not a weight, so one number is right in either unit --
  // and the lb default moved to 2.5 to match kg, which is what removed the branch.
  const { weightIncrement: weightStep, durationIncrement: DURATION_STEP } = useStepperIncrements(personId);
  // Their bar is on their own row and what kind of load it is on the catalog's (utils/plates.js wants both).
  const plateExercise = { ...exercise, loadType };
  const suggestsWeights = useSuggestedWeights(personId);
  // The suggested weight just taken here ({ personId, place, from, to }), for Undo.
  const [raised, setRaised] = useState(null);

  // Prefix-matches the registered defaults in queryClient.js (LOG_SET_MUTATION_KEY = ['logSet']),
  // so the mutationFn, retry policy, serial replay scope, and server-truth reconciliation (onSettled)
  // all come from there -- the same options a mutation RESTORED from the durable offline outbox
  // replays with. This component only supplies the observer-side callbacks (optimistic insert,
  // rollback, PR celebration), which are inherently interactive and don't apply to a silent replay.
  const logSetMutationKey = ['logSet', personId, exercise.id];

  const logSetMutation = useDurableMutation({
    mutationKey: logSetMutationKey,
    onMutate: async (vars) => {
      // Show the set instantly by writing an optimistic row into the session-keyed cache.
      // Only possible once a session exists to key the list on -- the very first set of a
      // brand-new workout has no session id yet, so it can't be written here; that case is
      // instead covered by pendingBeforeSession (derived below from the mutation cache via
      // useMutationState), which shows the entered weight/reps directly from the mutation's
      // variables until the real session materializes and this exercise's sessionSets query
      // picks up the confirmed row.
      //
      // The whole body is wrapped in try/finally so handleLogSet's tap-ack promise always
      // resolves -- including the no-session-yet early return, and even if cancelQueries/
      // setQueryData somehow throws -- so the Log Set button can never hang. This step has no
      // network dependency (cancelQueries/setQueryData are local cache operations), so it
      // resolves quickly regardless of connectivity, unlike the mutation's own settlement, which
      // TanStack's default networkMode:'online' can leave paused indefinitely while offline.
      try {
        if (!contextSessionId) {
          // Seed a provisional live session (id: null, so it can never leak into
          // contextSessionId/activeSessionId or any id-keyed query) so the banner/green
          // dot/End-workout button light up immediately -- whether this write is paused
          // offline, in flight, or retrying against a server that's down (a set logged
          // against an unreachable backend is just as "session started" as one that's
          // genuinely offline; neither should leave the user staring at no feedback until
          // a request that may never succeed finally settles). `?? prev` keeps the
          // EARLIEST start time across multiple sets logged before the session syncs and
          // never clobbers a real (or already-seeded) session. The real session (with the
          // correct startedAt) replaces this once it actually syncs, via the registered
          // liveSession invalidation; EndWorkoutSheet already clears it the same way.
          //
          // ...except an ENDED session, which is not "a real session" to keep. The raw cache can
          // still hold one that useLiveSession suppresses -- restored after a reload (2026-08-08), or
          // fetched back before its end reached the server -- and keeping it here left the new
          // workout with no placeholder at all: no banner, no dot, while its sets were logged.
          queryClient.setQueryData(
            queryKeys.liveSession(personId),
            (prev) => (prev && !isSessionEnded(personId, prev.id) ? prev : { id: null, startedAt: vars.clientLoggedAt }),
          );
          setJustAddedSetId(vars.tempId);
          return {};
        }
        const key = queryKeys.sessionSets(contextSessionId, exercise.id);
        await queryClient.cancelQueries({ queryKey: key });
        const previous = queryClient.getQueryData(key);
        const optimisticSet = { id: vars.tempId, weight: vars.weight, reps: vars.reps, durationSeconds: vars.durationSeconds ?? null, unit: defaultUnit, ...distanceOf(vars), ...(vars.warmup ? { warmup: true } : {}), optimistic: true };
        queryClient.setQueryData(key, (old) => [...(old ?? []), { ...optimisticSet, ...(!old || old.some((s) => s.ontoUnread) ? { ontoUnread: true } : {}) }]);
        setJustAddedSetId(vars.tempId);
        return { previous, key };
      } finally {
        const resolveAck = logAckResolvers.current.get(vars.tempId);
        if (resolveAck) {
          resolveAck();
          logAckResolvers.current.delete(vars.tempId);
        }
      }
    },
    onError: (error, vars, context) => {
      // A genuine 4xx is the server's definitive answer (bad input, a rejected request) -- roll
      // the optimistic set back and say so; it's not coming back on its own. Anything else (5xx /
      // timeout / network failure, reached only once shouldRetryWrite's retries are exhausted) is
      // transient: the write stays queued, visible (see unsyncedLogSets below), and durable via
      // the outbox, so there's nothing to roll back and no alarming toast -- it syncs once the
      // server/connection recovers, exactly like a paused-offline write.
      const isClientError = error?.status >= 400 && error?.status < 500;
      if (!isClientError) return;
      if (context?.key && context?.previous !== undefined) {
        queryClient.setQueryData(context.key, context.previous);
      }
      showToast(error.message || "Couldn't save that set", { tone: 'error' });
    },
    onSuccess: () => {
      // justAddedSetId is deliberately NOT re-stamped to the server id here. The row keeps its
      // tempId as its React key across the optimistic -> confirmed swap (see `rowKey` in the set
      // list below), so the stamp onMutate already set still matches and the
      // row opens once (openSetRow.js) instead of again on a remounted one.
      //
      // The refetch below is kept, though the registered LOG_SET default now writes the real session straight from this
      // response (queryClient.js) so contextSessionId no longer WAITS on this round trip. It stays
      // because it is what drives the liveSession prop in this component's own test harness, and
      // because a revalidation against server truth after a write is right on its own terms. It is
      // now a background refetch over an already-correct value, not the thing the set list is
      // blocked on -- TanStack dedupes it against the default's invalidation of the same key.
      if (!editingSessionId) refetchLiveSession?.();
      // ⚠️ THE PR CELEBRATION IS NO LONGER RAISED HERE. It is decided at DISPATCH, in
      // handleLogSet, from bests the client already holds -- see prDetection.js.
      //
      // It used to read the server's `result.isPR` off this response, which meant it never fired
      // at all in three of the four connectivity modes: hard-offline the mutation never settles,
      // lie-fi it settles with `data === undefined`, and a write replayed from the outbox after a
      // reload has no component observer, so this callback does not run even once the set lands.
      // A record set in a gym basement was silently never celebrated.
      //
      // `result.isPR` still exists on the wire (LogSetResultDto) and is simply not consumed.
      // Do NOT re-add a celebration here as a "belt and braces" second path: two mechanisms
      // answering one question is the bug resilience.md's mechanism table exists to prevent, and
      // they would disagree on the same set (the server compares against its own best at insert
      // time, which for a queued write can be hours later).
    },
    // No onSettled here -- reconciliation (invalidate sets/summary/liveSession/prs/history to server
    // truth) lives in the registered default so it ALSO runs when a queued write replays after a
    // reload, when this component's observer no longer exists.
  });

  // Every log-set mutation for this exercise that hasn't synced yet -- in flight, retrying,
  // paused offline, or terminal-errored against an unreachable server -- read from the shared
  // MutationCache via the write's own variables rather than logSetMutation's own reactive state, since a single
  // hook instance only reflects the most recently dispatched call and can't be trusted across an
  // exercise switch (ExerciseDetail isn't remounted when a routine advances -- LogTab keys it on
  // personId only; the predicate takes exercise.id fresh each render, so a stale exercise's
  // mutation naturally won't match). Deliberately not filtered to `status: 'pending'` -- a write
  // whose retries are exhausted (server down/unreachable) settles into 'error' but must stay
  // exactly as visible and durable as a paused one; only a definitive 4xx (the server's real
  // answer, rolled back by onError above) is excluded here.
  const unsyncedLogSets = useMutationState({
    filters: { mutationKey: LOG_SET_MUTATION_KEY, predicate: isSetOfExercise(personId, exercise.id) },
    select: (mutation) => ({
      tempId: mutation.state.variables?.tempId,
      mode: mutation.state.variables?.mode,
      sessionId: mutation.state.variables?.sessionId,
      exerciseId: mutation.state.variables?.exerciseId,
      status: mutation.state.status,
      isPaused: mutation.state.isPaused,
      failureCount: mutation.state.failureCount,
      errorStatus: mutation.state.error?.status,
      weight: mutation.state.variables?.weight,
      reps: mutation.state.variables?.reps,
      // Selected here or the row renders blank for a hold logged offline -- this projection is the
      // ONLY source of those rows while contextSessionId is null (the person's whole outage).
      durationSeconds: mutation.state.variables?.durationSeconds,
      unit: mutation.state.variables?.unit,
      distance: mutation.state.variables?.distance,
      distanceUnit: mutation.state.variables?.distanceUnit,
      clientLoggedAt: mutation.state.variables?.clientLoggedAt,
      // A timed routine's review facts (phase 5), so a queued one ranks as it will once saved.
      elapsedSeconds: mutation.state.variables?.elapsedSeconds,
      clockTimed: mutation.state.variables?.clockTimed,
      weightNotRecorded: mutation.state.variables?.weightNotRecorded,
      repsNotRecorded: mutation.state.variables?.repsNotRecorded,
      // Marked while still queued (lib/warmupMark.js).
      warmup: mutation.state.variables?.warmup,
    }),
  })
    // A create deleted mid-save is still pending until it lands and the DELETE_SET queued behind it
    // runs (offlineSetEdits.js's deleteQueuedSet) -- the row is gone as far as the person is concerned.
    .filter((m) => m.tempId && isUnsyncedWrite(m) && !isDeleteQueuedFor(queryClient, m.tempId))
    // A set still queued from a workout already ended is that workout's, not this one's: offline,
    // neither has a server id, so without this the next workout listed it (Duet run, Dec 8). The same
    // for one logged into another workout than the one open here (queuedSetOf.js).
    .filter((m) => isQueuedSetOf(queryClient, m, { personId, sessionId: editingSessionId, liveSessionId: liveSession?.id }));

  // "Saving..." is reserved for a write's very first attempt while it's genuinely in flight.
  // Once it's paused (offline), already failed at least once and is retrying, or sitting in a
  // transient error (retries exhausted, server still down), it's exactly as durable and editable
  // as an already-synced set (see offlineSetEdits.js -- lookup is by tempId regardless of
  // status), so it gets Edit/Delete instead of an indefinite spinner over a request that may
  // never succeed.
  const editableTempIds = unsyncedLogSets
    .filter((m) => m.isPaused || m.status === 'error' || m.failureCount > 0)
    .map((m) => m.tempId);

  // Sets whose onMutate had nowhere to write an optimistic row yet (no session existed at
  // dispatch time -- the very first set of a brand-new workout). Once a session exists,
  // onMutate's own optimistic insert already puts a matching-tempId row directly into
  // sessionSets, so this naturally excludes it there (no double-counting).
  //
  // The weight/reps are already known the instant a set is logged -- they're sitting right in
  // the mutation's own variables -- so always show them for real rather than an opaque shimmer,
  // regardless of whether this write is paused offline, still in flight, or stuck retrying
  // against a down server: "still saving" next to a blank row reads as "the app doesn't know
  // what I entered," which isn't true, and a request that never confirms would otherwise leave a
  // skeleton showing indefinitely instead of the values the user actually entered.
  // Sorted by clientLoggedAt, not left in mutation-cache order. restoreOutbox (outboxPersistence.js)
  // now registers restored writes in a single enqueue-order pass on reload (see outboxSequence.js),
  // and editing a pending set (EditSetModal.jsx / offlineSetEdits.js's patchPendingLogSetDisplay) no
  // longer removes or re-dispatches the underlying create -- it only patches its displayed
  // variables and queues a genuinely separate EDIT_SET write -- so neither path reorders the cache
  // anymore. This sort is now purely defensive: the "Set N" labels below are position-based, so
  // it's kept as a belt-and-suspenders guarantee rather than relying on mutation-cache order being
  // chronological.
  const pendingBeforeSession = unsyncedLogSets
    // Matches the confirmed row by EITHER id: `real.id === tempId` is the pre-existing case (an
    // onMutate optimistic row, which carries the tempId as its id), and `real.tempId === tempId` is
    // the row LOG_SET's onSettled seeded straight from the response, which carries the server id
    // with the tempId alongside. Without the second, a pending row stayed in this list until the
    // mutation flipped to 'success' -- and setQueryData and that dispatch are separated by an await
    // inside TanStack's execute(), so notifyManager could flush a render between them and paint the
    // set twice. Note this predicate FAILS OPEN: an id that doesn't match anything leaves the
    // pending row rendering exactly as before, so it can never make a logged set disappear.
    .filter((m) => !sessionSets.some((real) => real.id === m.tempId || real.tempId === m.tempId))
    .map((m) => ({
      id: m.tempId, optimistic: true, weight: m.weight, reps: m.reps, durationSeconds: m.durationSeconds ?? null, unit: m.unit, clientLoggedAt: m.clientLoggedAt,
      ...distanceOf(m),
      ...(m.elapsedSeconds != null ? { elapsedSeconds: m.elapsedSeconds } : {}),
      ...(m.clockTimed ? { clockTimed: true } : {}),
      ...(m.weightNotRecorded ? { weightNotRecorded: true } : {}),
      ...(m.repsNotRecorded ? { repsNotRecorded: true } : {}),
      ...(m.warmup ? { warmup: true } : {}),
    }))
    .sort((a, b) => new Date(a.clientLoggedAt ?? 0) - new Date(b.clientLoggedAt ?? 0));

  // Merged by time, not simply prepended. Usually these ARE the earliest set(s) of the session, but
  // not when the first set's save was still on the wire as the connection dropped: the next set is
  // logged with no session id (so it can only show here), and then the first set's response lands
  // and seeds sessionSets. Prepending put the second set above the first -- "Set 1" on the wrong
  // row, with the record badges (folded in display order) following it. See mergeSetsByTime.
  // Each set of an assisted machine says so itself, and so do the ones the server has not seen yet.
  const assistedLoad = isAssistedLoad(loadType);
  const marked = (set) => (assistedLoad && set ? { ...set, assisted: true } : set);
  // A row shown before its save was answered has no time of its own: the waiting save has it.
  const waitingAt = new Map(unsyncedLogSets.map((m) => [m.tempId, m.clientLoggedAt]));
  const timed = (row) => (row.createdAt == null && waitingAt.has(row.id) ? { ...row, clientLoggedAt: waitingAt.get(row.id) } : row);
  const displaySets = mergeSetsByTime(pendingBeforeSession, sessionSets.map(timed)).map(marked);

  // The best that the rows below are actually measured against. `summary.best` -- server or
  // derived-from-history -- cannot see a set that hasn't synced, so on its own it freezes for a
  // person's entire offline/lie-fi stretch while displaySets keeps growing, putting the PR pill on
  // the wrong row (see mergeBestWithLocalSets). displaySets, not sessionSets: while offline
  // onMutate writes no optimistic sessionSets row at all (that branch needs a real
  // contextSessionId, which stays null the whole time), so pendingBeforeSession is the only source
  // for those rows.
  //
  // Applied in every connectivity mode rather than gated on isPaused/isError: folding is a max, so
  // online -- where summary.best already includes every synced set -- it's a no-op except in the
  // brief window before the post-write refetch lands, where it just makes the badge correct sooner
  // instead of flickering onto a tying row and back off.
  // Not memoized on purpose: displaySets is rebuilt every render, so a useMemo keyed on it would
  // never hit. The fold is O(sets logged for this exercise this session) -- a handful of rows.
  //
  // ...and the summary's best is first checked against history's (mergeBestWithHistory, #326): the
  // summary can be a workout out of date while its refetch is in flight, and history is not. A max,
  // so it can only raise the bar. It feeds the Best card, the close-to-a-PR hint and the celebration
  // alike, so the three cannot disagree. When paused or errored `summary` IS derivedSummary, and the
  // merge is the identity. Not a connectivity branch: one code path in every mode.
  const effectiveBest = mergeBestWithLocalSets(
    mergeBestWithHistory(marked(summary?.best ?? null), marked(derivedSummary?.best ?? null)),
    displaySets,
    setsStartedAt,
  );

  // What a set at bodyweight has to beat, which is not the best above once any set had weight on it.
  const bodyweightReps = effectiveBodyweightReps(summary, derivedSummary, displaySets);

  // The first workout this exercise is done in: no cards, only "Best so far today" above Log set
  // (prDetection.js, "The first workout an exercise is done in is quiet"). This device's own History can
  // rule it out at any time, which is what ends it when the workout does.
  const inFirstWorkout =
    !derivedSummary?.lastSession &&
    (firstWorkoutOf === exercise.id ||
      (!editingSessionId && displaySets.length > 0 && summaryConfirmsNoneEarlier(summaryQuery)));

  // The same fold, one measure over, for the top-weight record. Both bests have to see the sets
  // on screen that have not synced, or a PR logged offline goes uncelebrated and the NEXT, lighter
  // set gets celebrated against the frozen value instead -- the exact failure mergeBestWithLocalSets
  // was written for. Checked against history first for the same #326 reason as effectiveBest.
  const effectiveHeaviestLb = mergeHeaviestWithLocalSets(
    mergePriorWithHistory(summary?.heaviestWeightLb, derivedSummary?.heaviestWeightLb),
    displaySets,
  );

  // And once more for cardio's two records (V178), for the same reasons.
  const distanceBests = distanceStyle
    ? effectiveDistanceBests(summary, derivedSummary, displaySets, setsStartedAt)
    : null;
  const hasDistanceRecord = distanceBests?.longestDistance != null;

  // WHICH RECORDS EACH ROW BELOW TOOK -- the same derivation History uses, filtered to this
  // exercise so it is not a whole-history walk on the app's hottest screen.
  //
  // This replaced formulas.js#isPrSet, which asked a different question ("is this my best", a
  // +-0.5 TIE) and therefore gave a different answer: hitting your best three times pilled all
  // three rows here and badged one row on History. One idea must not have two answers depending
  // on the tab. It also only ever knew about est. 1RM, so a top-weight record went unmarked here
  // while History marked it.
  //
  // displaySets, not sessionSets: offline `onMutate` writes no optimistic sessionSets row at all,
  // so pendingBeforeSession is the only source for those rows -- the same reason effectiveBest
  // folds displaySets. That is what makes a record set with no signal badge immediately.
  //
  // Not memoized, for the same reason effectiveBest isn't: displaySets is rebuilt every render, so
  // a useMemo keyed on it would never hit.
  // historyWithSaved: a finished workout still waiting on this phone counts, or a lighter one after it got the badges.
  const prMarksForSession = buildHistoryPrFlags(historyWithSaved, {
    exerciseId: exercise.id,
    liveSession: { id: contextSessionId, startedAt: setsStartedAt, entries: [{ exerciseId: exercise.id, sets: displaySets }] },
  }).setMarks.get(liveSessionPrFlagKey(contextSessionId, exercise.id)) || [];

  // What the DATA says this exercise should prefill to: the same set-index in the most recent
  // prior session, else the last set logged today, else blank. Computed during render, not in an
  // effect, so it can never be a frame behind the exercise on screen -- an effect runs after paint
  // at the earliest, which is what used to let the previous exercise's numbers show through.
  //
  // Reads `displaySets`, never `sessionSets`. Offline, `contextSessionId` stays null for the
  // person's entire outage, so the sessionSets query never runs and its data stays `[]` however
  // many sets they log; `pendingBeforeSession` is the only source for those rows. Reading
  // sessionSets here would freeze the set-index walk at set 1 and make the carry-forward invisible
  // for exactly as long as the outage lasts.
  //
  // "Last time" -- this prefill's source, and the Last time card's -- is the summary's lastSession
  // checked against history's (mergeLastSessionWithHistory, #326): the no-live-session summary can
  // be a workout out of date while its refetch is in flight, and history is not. Still gated on
  // `summary` exactly as before, so first-load behaviour (em dash until the summary lands) is
  // unchanged; only WHICH last session is used once there is one. Always one of its two inputs, so
  // it is safe in the recording effect's dependency list below.
  //
  // A summary kept on this device from before "Last time" stopped at the workout in view can still name a
  // later one, so it is passed over here too.
  const summaryLast =
    summary?.lastSession && isBeforePast(summary.lastSession.startedAt, editingStartedAt) ? summary.lastSession : null;
  const lastWarmedUp = useMemo(
    () => (warmingUp ? lastWarmup(historyWithSaved, exercise.id, contextSessionId, editingStartedAt) : null),
    [warmingUp, historyWithSaved, exercise.id, contextSessionId, editingStartedAt],
  );
  const lastSession = lastWarmedUp ?? (summary ? mergeLastSessionWithHistory(summaryLast, derivedSummary?.lastSession ?? null) : null);
  const earlierNumbers = useMemo(
    () => lastKnownNumbers(history, exercise.id, contextSessionId, editingStartedAt),
    [history, exercise.id, contextSessionId, editingStartedAt],
  );
  // This device's own History already says there is no earlier workout, so today's sets are all there is
  // to go by, without waiting for the summary to agree: under lie-fi it retries for seconds.
  const noneEarlier = derivedSummary != null && !derivedSummary.lastSession;
  // What the fields and the suggestion start from: "Last time" too, but never a timed routine's sets while there
  // are any others. The card above them still shows the last workout, whichever it was.
  const startSession = useMemo(
    () => startingSession(history, exercise.id, lastSession, contextSessionId, editingStartedAt),
    [history, exercise.id, lastSession, contextSessionId, editingStartedAt],
  );
  const usual = usualPrefill();
  function usualPrefill() {
    if (warmingUp) {
      // Only History knows last time's warm-ups. Anyone's first starts like any other set, below.
      if (historyLoading) return null;
      const today = warmupsAsSets(displaySets);
      if (lastWarmedUp || today.length > 0) {
        return computePrefillDraft({ sets: warmupsAsSets(lastWarmedUp?.sets) }, today, defaultUnit, null, distanceStyle);
      }
    }
    return summary || noneEarlier
      ? computePrefillDraft(startSession, startingSets(displaySets, startSession), defaultUnit, earlierNumbers, distanceStyle)
      : null;
  }
  // A set with a target of theirs starts at it, every time; only its blanks come from the above. A plan's reps only
  // open it for somebody who has never done the exercise, which this waits to be sure of.
  const hasHistory = usual == null || [earlierNumbers.counted, ...(startSession?.sets ?? [])].some((s) => s && isWorkingSet(s) && !s.repsNotRecorded);
  const nextTarget = openingTarget(target, targetForNextSet(target, targetSetsLogged), hasHistory);
  const prefill = prefillWithTarget(usual, nextTarget, defaultUnit);

  // The "Last time" card's other view: the earlier session holding this exercise's volume record.
  // Checked against history's like lastSession is, ranked in one merged kind like the volume prior.
  // Display only -- the prefill above keeps reading lastSession whichever view is showing, so a
  // card toggle can never change what gets logged.
  //
  // The switch is offered only when the two are different sessions. When they are the same, the
  // card says so instead; with fewer than two earlier sessions there is no best (a lone session is
  // a baseline -- see ExerciseSummaryDto) and the card is exactly what it always was.
  //
  // cardVolumeKind is also what each view's caption totals in ("5040 lb", "100 reps", "4:30").
  const cardVolumeKind = mergeVolumeKinds(summary?.volumeKind ?? null, derivedSummary?.volumeKind ?? null);
  const bestVolumeSession = summary
    ? mergeBestVolumeSessionWithHistory(summary.bestVolumeSession ?? null, derivedSummary?.bestVolumeSession ?? null, cardVolumeKind)
    : null;
  // What "Last time" draws: a workout saved with no weights, reps or times has nothing to say ("— — —").
  const shownLast = lastWarmedUp ?? (lastSession?.sets.some((s) => setHasNumbers(s) || s.elapsedSeconds != null) ? lastSession : null);
  // Not for cardio with a distance, whose card beside this one already holds its two records: its volume
  // is only its total time, a third number about the same run.
  const lastIsBestVolume = !hasDistanceRecord && !!lastSession && !!bestVolumeSession && bestVolumeSession.sessionId === lastSession.sessionId;
  const canShowBestVolume = !hasDistanceRecord && !!shownLast && !!bestVolumeSession && !lastIsBestVolume;
  // A little more than last time, once every planned set was hit (utils/suggestedTarget.js): before this step's
  // first set of the day, and never in a past workout. Taken, the target itself moves, so what is kept here is
  // only what Undo needs, for as long as the target still reads what the tap made it.
  const suggestion =
    suggestsWeights && onRaiseTarget && !warmingUp && targetSetsLogged === 0 && !editingSessionId
      ? suggestTarget({ target, lastSession: startSession, weightStep, unit: defaultUnit, loadType })
      : null;
  const cardPlace = `${exercise.id}:${target ? (prescribed?.id ?? '') : ''}`;
  const taken =
    raised?.personId === personId && raised.place === cardPlace && targetSetsLogged === 0 && isTargetNow(target, raised.to) ? raised : null;
  function moveTarget(from, to) {
    onRaiseTarget(from, to);
    // Numbers they had typed here give way to the ones they just asked for.
    if (userOwnsDraft) commitDraft({ weight: convertWeight(to.weight, to.unit, defaultUnit), reps: to.reps });
  }
  const targetOffer = taken
    ? { gain: suggestionGain(taken), onUndo: () => { setRaised(null); moveTarget(taken.to, taken.from); } }
    : suggestion && {
        hit: suggestion.hit,
        label: suggestionLabel(suggestion),
        onTake: () => { setRaised({ personId, place: cardPlace, ...suggestion }); moveTarget(suggestion.from, suggestion.to); },
      };

  // The card's pages, first the one an exercise opens on: its target when it has one (Nate, 2026-12-25:
  // "shown first/default"), then the two above. One that isn't there is left out, and with one page there
  // is nothing to turn. Turned, it stays turned while sets are logged; another exercise, or the same one at
  // another step, opens on its first page again.
  const cardPages = [
    target && { view: 'target', name: 'Target' },
    shownLast && { view: 'last', name: 'Last time', session: lastSession },
    canShowBestVolume && { view: 'bestVolume', name: 'Best volume', session: bestVolumeSession },
  ].filter(Boolean);
  const lastCardPage = lastCardView.place === cardPlace ? Math.max(0, cardPages.findIndex((page) => page.view === lastCardView.view)) : 0;
  const nextCardPage = (lastCardPage + 1) % Math.max(1, cardPages.length);

  // The pages are a horizontal scroll-snap strip, so a swipe is the browser's own scroll
  // and `lastCardView` follows it (handleLastCardScroll). The pager button goes the other way: it
  // sets the view and scrolls to it. While that scroll is in flight its intermediate positions are
  // ignored -- read halfway, they would flip the view straight back.
  const lastCardPagerRef = useRef(null);
  const pagerScrollTarget = useRef(null);
  const setLastCardPage = (page) => setLastCardView({ place: cardPlace, view: cardPages[page]?.view });
  function showLastCardPage(page) {
    setLastCardPage(page);
    const el = lastCardPagerRef.current;
    if (!el?.clientWidth) return;
    pagerScrollTarget.current = page;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (typeof el.scrollTo === 'function') el.scrollTo({ left: page * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
    else el.scrollLeft = page * el.clientWidth;
  }
  function handleLastCardScroll(e) {
    const el = e.currentTarget;
    if (!el.clientWidth) return;
    const page = Math.round(el.scrollLeft / el.clientWidth);
    if (pagerScrollTarget.current !== null) {
      if (page === pagerScrollTarget.current && Math.abs(el.scrollLeft - page * el.clientWidth) < 2) {
        pagerScrollTarget.current = null;
      }
      return;
    }
    if (page !== lastCardPage) setLastCardPage(page);
  }
  // Keep the strip on the page the state names whenever they disagree outside a gesture: a remount
  // (the summary skeleton, a person switch back) starts the strip at page 0, and the routine strip
  // swaps exercises WITHOUT remounting, which resets the view to the first page but not the scroll.
  // Mid-swipe they agree by construction -- the scroll handler moves the state at the halfway point.
  useLayoutEffect(() => {
    const el = lastCardPagerRef.current;
    if (!el?.clientWidth || pagerScrollTarget.current !== null) return;
    if (Math.round(el.scrollLeft / el.clientWidth) !== lastCardPage) el.scrollLeft = lastCardPage * el.clientWidth;
  });

  // The set they logged from this draft is in the list: the carry-forward re-seed, and the only thing
  // allowed to replace a value the person typed. Log set stamps the draft ('logged', with the count then).
  //
  // ⚠️ Only a set logged HERE. The list also grows when it arrives late, or when a set from the Watch or
  // another phone does, and on a slow connection that put the old number back over the one just typed, in
  // the moment before the tap: 101 typed, 100 saved (offline review, 2026-12-27).
  //
  // Strictly `>`, never `!==`. displaySets.length is transiently 0 while sessionSets reloads, which
  // happens on every remount (LogTab renders this under `selectedExercise &&`).
  const setLoggedSinceSeed = draftSource === 'logged' && displaySets.length > draftSetCount;

  // The person owns the value once they have typed or stepped it, and keeps owning it until they
  // log a set or leave for another exercise. Everything else that moves underneath -- a background
  // revalidation, the window-focus refetch that summaryQuery's staleTime: 0 guarantees, a pending
  // row reconciling into a real one -- must NOT re-seed over it.
  //
  // Without this, the re-seed could land after the person had typed a weight and before they tapped
  // Log set, and the set was silently logged at the prefill instead. Locally those queries return
  // in milliseconds so it almost never lost; against a deployed backend it did. See
  // docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md.
  //
  // ⚠️ The stamp is compared through resolveExerciseId, not raw. A custom exercise is opened under
  // its TEMP id the moment it is created, and when the create syncs LogTab moves the selection to
  // the real id -- the same exercise, but `draftExerciseId === exercise.id` read that as "you left
  // for another exercise" and re-seeded. So a weight or hold set on a brand-new exercise was logged
  // at the prefill whenever the create landed between the typing and the tap: never locally (the
  // round trip beats any thumb), routinely on lower (~800ms). Found by the nightly WebKit run's
  // endurance.spec "add its own timed exercise" (0:20 dialled, 0:30 logged), 2026-11-19.
  // setExerciseIdMapping runs before LogTab's remap, so the mapping exists by the render that swaps.
  const userOwnsDraft =
    draftExerciseId != null
    && resolveExerciseId(draftExerciseId) === resolveExerciseId(exercise.id)
    && (draftSource === 'user' || draftSource === 'logged')
    && !setLoggedSinceSeed;

  // Paint the stored draft only while the person owns it; otherwise the freshly computed prefill,
  // and null (em dash) when even that isn't known yet. The draft lives in AppStateProvider ABOVE
  // the router, so it survives this component's unmount and still holds the PREVIOUS exercise's
  // numbers on a fresh mount -- painting those would assert "this is your history for this
  // exercise", which is false. Reps gets a null state for the same reason weight has one: an
  // honest blank beats another exercise's rep count.
  // What each box holds while it is being typed in ('typed', 'empty'), else null.
  const [weightTyping, setWeightTyping] = useState(null);
  const [repsTyping, setRepsTyping] = useState(null);
  // Which exercise "+ Add weight" was tapped on (N32): by id, since a routine swaps the exercise
  // without remounting this screen. Compared through resolveExerciseId, like the draft's stamp: a new
  // exercise's temp id becomes its real one when the create syncs, and the box must not close then.
  const [addWeightFor, setAddWeightFor] = useState(null);
  // A number still blank in their draft was not known when they set the other one, so it is filled in
  // once it is. Without that, a weight typed before last time had loaded left Reps at a dash for good.
  // A box they emptied stays empty instead, and Log set asks for its number (Nate, 2026-12-26).
  const weightEmptied = userOwnsDraft && weightDraft === EMPTIED;
  const repsEmptied = userOwnsDraft && repsDraft === EMPTIED;
  const shownWeightOrBlank = weightEmptied ? null : ((userOwnsDraft ? weightDraft : null) ?? prefill?.weight ?? null);
  // ## A first set asks for its weight according to the exercise's load type (decided 2026-11-24)
  //
  // Blank means no history to fill in from: this person's first set of this exercise, nothing
  // logged today. What blank should then MEAN depends on the exercise:
  //   - bodyweight: 0, under "Added" (lb or kg on top of you) -- "just me" is the right first answer, one tap.
  //   - external:   genuinely empty, and Log set waits for a number ("Enter a weight"), with
  //                 "Enter 0 for bodyweight" under it for anyone who does it without. Before this a blank
  //                 logged 0, so a new person's first Barbell Bench Press was recorded as a
  //                 bodyweight set ("BW x 8") and took a Most reps record.
  // Only blank is affected: a prefill, a carried-forward set or a typed 0 always logs as it reads.
  // Not a connectivity branch -- the load type rides on the cached catalog row.
  const bodyweightLoad = isBodyweightLoad(loadType);
  const weightUnitText = bodyweightLoad ? `${defaultUnit} added` : assistedLoad ? `${defaultUnit} help` : defaultUnit;
  // Both readings of a blank wait for `usual` (the screen KNOWS there is no history): before that
  // the em dash stays, or a bodyweight exercise with weighted history would flash 0 before its 25
  // (`log-workout.spec.ts` / `parity-active-loop.spec.ts` sample every frame for that flash).
  // `usual` exists once the summary has answered, or this device's History says there is no earlier
  // workout. The second matters under lie-fi, where the summary request keeps retrying for seconds --
  // without it Log set read "Log set" and then flipped to "Enter a weight" under the thumb.
  const blankIsKnown = usual != null;
  // The summary has given up (offline, or errored) and there is no History here either.
  const cannotKnow = summary == null && (summaryQuery.isPaused || summaryQuery.isError);
  const shownWeight = shownWeightOrBlank ?? (bodyweightLoad && (blankIsKnown || cannotKnow) ? 0 : null);
  // While that is still loading, a blank must not
  // flash "Enter a weight" over an exercise that has history: Log set keeps its name and waits
  // (`missing` below). If it can never be known (a device that has never held this person's History,
  // with no connection), it asks too: typing the number is always a way on.
  // A number being typed counts: it commits on blur, which the tap on Log set itself causes, so the
  // button must already be enabled when that tap lands (`log-workout.spec.ts`, "no blur first").
  const weightBlank = !bodyweightLoad && (weightTyping === 'empty' || (shownWeight == null && weightTyping == null));
  const needsWeight = weightBlank && (blankIsKnown || cannotKnow || weightEmptied || weightTyping === 'empty');
  // N32 (Duet loop 5): on a bodyweight move the weight stepper ("lb added") is hidden behind
  // "+ Add weight" until it is asked for on this exercise, or there is added weight to show (a
  // prefill from last time, or a typed value). Hidden, the weight logs as 0, as a blank always has.
  // Cardio with a distance has no "+ Add weight": a run in a vest is rare, so its switch is in Customize.
  const showWeightStepper = !bodyweightLoad || resolveExerciseId(addWeightFor) === resolveExerciseId(exercise.id) || (shownWeight ?? 0) > 0;
  const shownReps = repsEmptied ? null : ((userOwnsDraft ? repsDraft : null) ?? prefill?.reps ?? null);
  const shownDuration = userOwnsDraft ? durationDraft : (prefill?.durationSeconds ?? null);
  // A distance is optional, so a blank one stays blank and never waits for anything. Its unit is the one
  // this exercise was last logged in (computePrefillDraft), until "Distance in" changes it here.
  const distanceUnit = distanceStyle
    ? ((userOwnsDraft ? distanceUnitDraft : prefill?.distanceUnit) ?? defaultDistanceUnit(distanceStyle, defaultUnit))
    : null;
  const shownDistance = distanceStyle ? ((userOwnsDraft ? distanceDraft : prefill?.distance) ?? null) : null;

  // Everything that has to produce a NUMBER reads these; only the on-screen value keeps the null so
  // it can render as an em dash. The defaults are where stepping starts from a blank. They are never
  // logged unseen: Log set waits while a number is `missing`.
  const weightValue = shownWeight ?? 0;
  const repsValue = shownReps ?? 8;
  // Cardio with a distance has no such default: a 30 second run is nobody's, so its time starts from
  // nothing and Log set waits for one (needsTime).
  const durationValue = shownDuration ?? (distanceStyle ? 0 : 30);

  // While a hold is running the stepper shows live elapsed time rather than the stored draft --
  // the number IS the timer. Stopping commits it through commitDraft like any typed value.
  const runningHoldElapsed = holdTimers[personId]?.elapsed ?? null;
  const holdRunning = isDuration && runningHoldElapsed !== null;
  const displayedDuration = holdRunning ? runningHoldElapsed : shownDuration;
  // Nothing saves a number that isn't on screen (2026-12-26: Log set saved 8 reps under a dash, and 0:30
  // for a time that had been cleared). The button says which one to enter once the screen knows there is
  // no earlier one to fill in from, so the words can't flash over a real one. A bodyweight move with no
  // weight is not missing one: "+ Add weight" is there instead of a box.
  const needsTime = isDuration && shownDuration == null && !holdRunning;
  const repsBlank = !isDuration && (repsTyping === 'empty' || (shownReps == null && repsTyping == null));
  const needsReps = repsBlank && (blankIsKnown || cannotKnow || repsEmptied || repsTyping === 'empty');
  const missing = needsTime || repsBlank || weightBlank;
  const weightHint = emptyWeightHint({ name: exercise.name, loadType });
  const missingLabel = needsWeight ? (assistedLoad ? 'Enter the help' : 'Enter a weight')
    : needsTime && (blankIsKnown || cannotKnow) ? 'Enter a time'
    : needsReps ? 'Enter reps'
    : null;
  const pace = distanceStyle && !holdRunning
    ? paceParts({ distance: shownDistance, distanceUnit, durationSeconds: shownDuration }, distanceStyle)
    : null;

  // Every user edit carries the whole on-screen state and claims ownership. Only Log set passes a source.
  const commitDraft = (patch) =>
    setDraft({
      exerciseId: exercise.id,
      weight: weightEmptied ? EMPTIED : shownWeight,
      reps: repsEmptied ? EMPTIED : shownReps,
      durationSeconds: shownDuration,
      ...(distanceStyle ? { distance: shownDistance, distanceUnit } : {}),
      setCount: displaySets.length,
      source: 'user',
      ...patch,
    });

  // Added weight on a bodyweight move is the one box that may be left empty: that is none.
  function changeWeight(weight) {
    commitDraft({ weight: weight != null ? clampWeight(weight) : bodyweightLoad ? 0 : EMPTIED });
  }
  function decWeight() {
    commitDraft({ weight: Math.max(0, Math.round((weightValue - weightStep) * 100) / 100) });
  }
  function incWeight() {
    commitDraft({ weight: clampWeight(Math.round((weightValue + weightStep) * 100) / 100) });
  }
  // The second stepper is Reps or Time depending on the exercise. Reps clamps at 0. Time steps in
  // 5s -- the granularity a hold is actually worth adjusting by -- and stepping off the bottom
  // CLEARS the field rather than parking on 0:01. Same rule as the picker: there is no 0-second
  // hold, so 0 means "no duration chosen" and renders as the em dash. Parking at the minimum
  // instead would leave 0:01 sitting there looking like a deliberate choice, and give the last
  // press of the - button nothing to do.
  function decSecond() {
    if (!isDuration) {
      commitDraft({ reps: Math.max(0, repsValue - 1) });
      return;
    }
    const next = durationValue - DURATION_STEP;
    commitDraft({ durationSeconds: next <= 0 ? null : next });
  }
  function incSecond() {
    if (isDuration) commitDraft({ durationSeconds: durationValue + DURATION_STEP });
    else commitDraft({ reps: repsValue + 1 });
  }
  function changeSecond(value) {
    if (!isDuration) {
      commitDraft({ reps: value == null ? EMPTIED : Math.max(0, Math.round(value)) });
      return;
    }
    // null is the picker's cleared state, and it is deliberately NOT clamped up to the minimum:
    // it means "no duration chosen", the same em-dash blank weight and reps already have. Blank
    // can always be chosen here; Log set then says "Enter a time" (`missing`).
    commitDraft({ durationSeconds: value == null ? null : Math.max(MIN_HOLD_SECONDS, Math.round(value)) });
  }

  function changeDistance(value) {
    commitDraft({ distance: value > 0 ? value : null });
  }
  // From Customize. The distance on screen is re-read in the new unit rather than kept as a number: 5 miles
  // turned into 5 kilometers would be a different run.
  function changeDistanceUnit(unit) {
    if (unit !== distanceUnit) commitDraft({ distance: convertDistance(shownDistance, distanceUnit, unit), distanceUnit: unit });
  }
  function changeAddedWeight(on) {
    setAddWeightFor(on ? exercise.id : null);
    if (!on && weightValue > 0) commitDraft({ weight: 0 });
  }

  // Start fills the field hands-free; Stop just writes the elapsed seconds into the draft. Stop
  // deliberately does NOT log: a mis-tap would otherwise commit a set, and "review, then tap Log
  // set" is what the primary button means on every other exercise. The timer is a nicer way to
  // type a number, nothing more.
  function handleToggleHold() {
    if (holdRunning) {
      const elapsed = stopHoldTimer(personId);
      setHoldStartedAt(null);
      if (elapsed !== null) commitDraft({ durationSeconds: elapsed });
      return;
    }
    const startedAt = Date.now();
    // Persisted synchronously (localStorage) so swUpdate's silent post-deploy reload resumes the
    // hold instead of destroying it mid-effort -- see AppStateContext's holdStartedAt.
    setHoldStartedAt(startedAt);
    // startHoldTimer already drops this person's IN-MEMORY rest timer (they have visibly stopped
    // resting, and two competing clocks on screen is nonsense). The persisted copy has to go in the
    // same step, or a reload mid-hold resurrects the rest timer that was just cleared.
    setRestTimer({});
    startHoldTimer(personId, startedAt);
  }

  // Resume a hold that was running when the document died. UIContext is in-memory, so only the
  // persisted timestamp survives; recomputing elapsed from it is also what makes the timer immune
  // to iOS suspending interval callbacks while the screen is locked.
  useEffect(() => {
    if (!isDuration || !holdStartedAt || holdTimers[personId]) return;
    startHoldTimer(personId, holdStartedAt);
    // Runs only to re-adopt a persisted hold; holdTimers is read, not tracked, to avoid re-adopting
    // the timer we just stopped.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDuration, holdStartedAt, personId]);

  // While this person rests, the Lock Screen's card names the set these fields would log.
  const restStart = editingSessionId ? null : (restTimers[personId]?.startedAt ?? null);
  const nextSet = isDuration
    ? { weight: weightValue, durationSeconds: durationValue, unit: defaultUnit, ...distanceOf({ distance: shownDistance, distanceUnit }) }
    : { weight: weightValue, reps: repsValue, unit: defaultUnit };
  const restNext = restStart == null ? null : missing ? exercise.name : `${exercise.name} ${formatSetSpaced(nextSet)}`;
  useEffect(() => {
    if (restNext) setRestNext(personId, restNext);
  }, [restNext, restStart, personId, setRestNext]);

  // Commits the computed prefill and claims the stamp for this exercise. Still needed alongside the
  // render-time derivation above: this is what re-seeds the carry-forward after a set is logged,
  // and what records that the value on screen is a prefill rather than the person's own.
  useEffect(() => {
    if (!prefill || userOwnsDraft) return;
    setDraft({
      exerciseId: exercise.id,
      weight: prefill.weight,
      reps: prefill.reps,
      durationSeconds: prefill.durationSeconds,
      ...(distanceStyle ? { distance: prefill.distance, distanceUnit: prefill.distanceUnit } : {}),
      setCount: displaySets.length,
      source: 'prefill',
    });
    // `prefill` is deliberately not a dep -- it's a fresh object every render, which would loop. Its
    // numbers are: an edit, or History arriving, can change them with everything else unchanged.
    // `startSession` IS one (#326): history can now change the prefill without `summary` changing, and
    // the recorded seed must follow it. It is memoized on cached objects, never a fresh one each render,
    // so it cannot loop -- and `userOwnsDraft` above still keeps it off a typed value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise.id, summary, startSession, displaySets.length, userOwnsDraft, prefill?.weight, prefill?.reps, prefill?.durationSeconds, prefill?.distance, prefill?.distanceUnit]);

  function showLogged(setNumber, words) {
    clearTimeout(loggedTimer.current);
    setJustLogged({ exerciseId: exercise.id, setNumber, words });
    loggedTimer.current = setTimeout(() => setJustLogged(null), LOGGED_MS);
  }

  function handleLogSet({ paceChecked = false } = {}) {
    // The button is disabled while a number is missing; this is the backstop for a keyboard Enter or a
    // click that raced the render.
    if (missing || leaveNumberBox()) return;
    // A run nobody can run is asked about first, before anything below has started or been celebrated.
    // Cancel leaves the numbers, and a running timer, as they were.
    const going = {
      ...distanceOf({ distance: shownDistance, distanceUnit }),
      durationSeconds: holdRunning ? runningHoldElapsed : durationValue,
    };
    if (distanceStyle && !paceChecked && isImplausiblePace(going, distanceStyle)) {
      openConfirm(
        `${formatDistance(going.distance, going.distanceUnit)} in ${formatRestTime(going.durationSeconds)} is ${formatPace(going, distanceStyle)}. That looks too fast, so check the distance and the time.`,
        () => {
          handleLogSet({ paceChecked: true });
        },
        { title: `Is that ${paceWord(distanceStyle)} right?`, confirmLabel: 'Log it anyway', destructive: false },
      );
      return;
    }
    // A running hold is the value being logged -- take it rather than the stale draft, and clear
    // the timer so the next set starts from zero.
    let loggedDuration = durationValue;
    if (holdRunning) {
      const elapsed = stopHoldTimer(personId);
      if (elapsed !== null) loggedDuration = elapsed;
    }
    if (holdStartedAt) setHoldStartedAt(null);
    // Rest timer starts immediately for the "instant" feel; it's a live-only concept.
    //
    // The target is resolved ONCE, here, and snapshotted into the timer -- never re-derived from
    // whatever exercise happens to be selected later. Both values are also persisted synchronously
    // (localStorage) so the timer survives swUpdate's silent post-deploy reload, exactly as the hold
    // timer's start does; AppShell resumes from them on mount.
    // Not while this person is in a timed routine that is playing: the player owns the timing, and
    // there is one clock on screen (the plan, Phase 4).
    if (!restsAfterSet && !editingSessionId) {
      clearRestTimer(personId);
      setRestTimer(null);
    } else if (!editingSessionId && !(timedPlay.isPlaying && timedPlay.includes(personId))) {
      const restStartedAt = Date.now();
      const restTargetSeconds = resolveRestTargetSeconds({
        personExercise: exercise,
        person: people.find((p) => p.id === personId),
      });
      startRestTimer(personId, restTargetSeconds, restStartedAt);
      setRestTimer({ startedAt: restStartedAt, targetSeconds: restTargetSeconds });
    }
    // ## The PR celebration, decided HERE rather than from the server's response
    //
    // Everything below reads values the client already holds, so it runs identically online, under
    // lie-fi, hard-offline and pinned-offline. That is the whole point: this used to hang off the
    // log-set response, which never arrives in three of those four modes. One code path, no
    // useOnlineStatus, nothing that behaves differently by connectivity -- so it is not a branch
    // that belongs on resilience.md's register.
    //
    // It also cannot double-fire: a write replayed from the outbox has no component observer, so
    // this function is not reached again for a set already logged.
    // ⚠️ WRAPPED, AND THE WRAP IS THE POINT: a celebration must never be able to stop a set
    // being logged. Everything below is decoration over a write that has not been dispatched yet,
    // so any defect in it -- a measure spec this build does not know, a malformed restored
    // summary, a context missing its action -- would otherwise throw out of handleLogSet and lose
    // the set entirely. Losing a rep because the confetti broke is the worst possible trade, and
    // "show what's cached / queue and retry, never silently lost" is the whole contract.
    try {
      const loggedSet = marked({
        weight: weightValue,
        reps: isDuration ? 0 : repsValue,
        durationSeconds: isDuration ? Math.max(MIN_HOLD_SECONDS, loggedDuration) : null,
        unit: defaultUnit,
        ...distanceOf({ distance: shownDistance, distanceUnit }),
        ...(warmingUp ? { warmup: true } : {}),
      });
      // effectiveBest / effectiveHeaviestLb are the bests BEFORE this set: displaySets has not grown
      // yet at this point in the tap.
      const priorBests = {
        best: effectiveBest,
        bodyweightReps,
        heaviestLb: effectiveHeaviestLb,
        distance: distanceMeasure(distanceBests?.longestDistance),
        speed: speedMeasure(distanceBests?.bestPace),
      };
      // Quiet for the whole of an exercise's first workout, only when the server has confirmed there was
      // none before it -- otherwise the full "New PR!" below. See prDetection.js#isCertainFirstEver.
      const neverLogged = !warmingUp && isCertainFirstEver(priorBests, summaryConfirmsNeverLogged(summaryQuery));
      const quiet = inFirstWorkout || neverLogged;
      if (neverLogged) setFirstWorkoutOf(exercise.id);
      const prTypes = setPrTypes(loggedSet, priorBests);

      // Session volume is the one celebrated measure that is not a property of this set, so it is
      // asked as a CROSSING: did the running total for this exercise pass the record with this set.
      // That is inherently once-per-session and needs no session id -- which matters, because
      // contextSessionId is null for a person's whole offline stretch.
      //
      // The measure (pounds, reps or seconds) is the exercise's over EVERYTHING known: the
      // summary's kind covers synced history, and today's sets -- this one included -- may not
      // have synced yet. One loaded set flips an all-bodyweight exercise to pounds, which is why
      // the kind is merged rather than read off either side alone. A never-logged exercise has no
      // prior at all, so its first workout never celebrates volume (sessionVolume.js).
      const todaysSets = [...displaySets, loggedSet];
      //
      // History's kind and prior join the summary's for #326 (see effectiveBest): an out-of-date
      // summary can miss the last workout, including the first loaded set that turned the exercise
      // into pounds. Each prior is re-expressed in the ONE merged kind before the max, so pounds are
      // never compared with reps.
      const volumeKind = mergeVolumeKinds(
        mergeVolumeKinds(summary?.volumeKind ?? null, derivedSummary?.volumeKind ?? null),
        volumeKindOf(todaysSets),
      );
      const volumeBefore = sessionVolume(displaySets, volumeKind);
      const volumeAfter = sessionVolume(todaysSets, volumeKind);
      const priorVolume = mergePriorWithHistory(
        priorSessionVolume(summary, volumeKind),
        priorSessionVolume(derivedSummary, volumeKind),
      );
      const alreadyCelebrated = latchedVolume(volumePrCelebrated?.[exercise.id], volumeKind);
      const volumePr =
        canTakeVolumeRecord(todaysSets) &&
        crossesSessionVolume(volumeBefore, volumeAfter, priorVolume) &&
        // The churn backstop, not the mechanism -- see PERSON_DEFAULTS.volumePrCelebrated.
        (alreadyCelebrated == null || volumeAfter > alreadyCelebrated);
      if (volumePr) {
        prTypes.push('sessionVolume');
        recordVolumePrCelebrated(exercise.id, { kind: volumeKind, value: volumeAfter });
      }

      if (quiet) {
        // Their very first set in Huddle gets one card, which also says why there are no more today. Not
        // in a workout logged for another day, and not unless Free is known to be hiding nothing older.
        const firstEver =
          neverLogged &&
          !hasLogged &&
          !editingSessionId &&
          !historyLoading &&
          !history.some((session) => session.entries?.some((entry) => entry.sets?.length)) &&
          queryClient.getQueryData(queryKeys.historyWindow(personId))?.hiddenSessions === 0;
        if (firstEver) {
          showCelebration({
            exerciseName: exercise.name,
            personFirstName: activePersonFirstName ?? null,
            firstTime: true,
            prs: [{ type: 'startingMark', valueText: startingMarkText(loggedSet) }],
          });
        }
      } else if (prTypes.length > 0) {
        const setText = formatSetSpaced({
          weight: loggedSet.weight,
          reps: loggedSet.reps,
          durationSeconds: loggedSet.durationSeconds,
          unit: defaultUnit,
        });
        const isHold = loggedSet.durationSeconds != null;
        const loggedWeight = Number(loggedSet.weight) || 0;
        const repsText = `for ${loggedSet.reps} ${loggedSet.reps === 1 ? 'rep' : 'reps'}`;
        const rows = prTypes.map((type) => {
          if (type === 'heaviest') {
            return {
              type,
              valueText: `${loggedWeight} ${defaultUnit}`,
              // The value IS the weight, so repeating it would say nothing -- the reps are the
              // new information. The card reads "Top weight · for 8 reps". On a hold reps are 0,
              // so naming the record is the only honest caption there.
              caption: isHold ? 'Heaviest load held' : repsText,
            };
          }
          if (type === 'sessionVolume') {
            return {
              type,
              valueText: formatVolume(volumeAfter, volumeKind, defaultUnit),
              caption: `${todaysSets.length} ${todaysSets.length === 1 ? 'set' : 'sets'} this workout`,
            };
          }
          if (type === 'longestDistance') {
            return {
              type,
              valueText: formatDistance(loggedSet.distance, loggedSet.distanceUnit),
              caption: `${formatRestTime(loggedSet.durationSeconds)} · ${formatPace(loggedSet, distanceStyle)}`,
            };
          }
          if (type === 'bestPace') {
            return {
              type,
              label: paceRecordName(distanceStyle),
              valueText: formatPace(loggedSet, distanceStyle),
              caption: `${formatDistance(loggedSet.distance, loggedSet.distanceUnit)} in ${formatRestTime(loggedSet.durationSeconds)}`,
            };
          }
          // est1rm. ONE caption, chosen here rather than a boolean the overlay re-interprets.
          //
          // It was `isBodyweight: isBodyweight || isHold`, and PRCelebration rendered the literal
          // word "Bodyweight" for that flag -- so EVERY hold was captioned "Bodyweight", including
          // one logged with weight on it. The comment said a hold "takes the same rep-focused
          // presentation branch", which is true of the LAYOUT and false of the LABEL; one flag was
          // answering both questions. The caption does not repeat the word "hold": the badge above
          // already reads "Longest time", so what is missing for a weighted hold is only the load.
          // The badge above now names the measure, so this no longer prefixes "Est. 1RM ·" --
          // that read twice in the same row. What is left is the set the estimate came from,
          // which is what the records table shows in parentheses after the number.
          const caption = isHold
            ? loggedWeight > 0
              ? `Weighted · ${loggedWeight} ${defaultUnit}`
              : 'Bodyweight'
            : loggedWeight === 0
              ? 'Bodyweight'
              : assistedLoad
                ? repsText
                : setText;
          return {
            type,
            // The overlay picks the clock from this set. The type stays est1rm.
            set: loggedSet,
            // ⚠️ Not "Est. 1RM" in all three cases -- see est1rmLabelForSet. Shared with
            // History's badge so the same record cannot be named two different things on the two
            // screens it appears on.
            label: est1rmLabelForSet(loggedSet),
            // epley() now carries the 12-rep cap, so this is the same number the board will show.
            // No trailing "hold": the badge above already names it "Longest time", and repeating
            // the word on the big number under it was the actual redundancy, not a second naming.
            valueText: isHold
              ? formatRestTime(loggedSet.durationSeconds)
              : loggedWeight === 0
                ? `${loggedSet.reps} reps`
                : assistedLoad
                  ? `${loggedWeight} ${defaultUnit}`
                  : `${epley(loggedWeight, loggedSet.reps)} ${defaultUnit}`,
            caption,
          };
        });
        showCelebration({
          exerciseName: exercise.name,
          picture: exercisePicture,
          firstTime: false,
          ...withGains(rows, {
            set: loggedSet,
            unit: defaultUnit,
            distanceStyle,
            volumeKind,
            volumeAfter,
            priors: {
              best: isBodyweightReps(loggedSet) ? { weight: 0, reps: bodyweightReps, unit: defaultUnit } : effectiveBest,
              heaviestLb: effectiveHeaviestLb,
              longestDistance: distanceBests?.longestDistance,
              bestPace: distanceBests?.bestPace,
              volume: priorVolume,
            },
            history: historyWithSaved,
            exerciseId: exercise.id,
            current: {
              sets: todaysSets,
              sessionId: contextSessionId,
              startedAt: setsStartedAt ?? null,
              past: !!editingSessionId,
            },
          }),
        });
      }
      recordHasLogged();
    } catch {
      // Deliberately silent. There is nothing a person could do about it and nothing to retry;
      // the set below is logged either way, which is the part that matters.
    }

    const tempId = `optimistic-${newId()}`;
    // Button's pending window ends as soon as the optimistic write lands (onMutate, above),
    // not once the server responds -- onMutate has no network dependency, so this resolves
    // quickly even while offline. The real request continues independently via .mutate();
    // its own progress is tracked per-row (Saving.../"Will sync..."), not by the button.
    const ack = new Promise((resolve) => {
      logAckResolvers.current.set(tempId, resolve);
    });
    // Every field the replay needs is passed as serializable variables -- nothing captured from a
    // closure -- so a mutation restored from the durable outbox after an app close can re-run
    // identically. `mode`/`sessionId` tell the registered mutationFn which endpoint to hit.
    const logged = {
      mode: editingSessionId ? 'session' : 'live',
      personId,
      sessionId: editingSessionId || null,
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      unit: defaultUnit,
      // A blank draft logs as 0 rather than blocking the tap: 0 is exactly right for a
      // first-ever bodyweight exercise, and refusing the tap would punish that case to protect
      // a weighted one where the em dash is already visibly not a number.
      weight: weightValue,
      // Exactly one measure, matching the exercise's tracking type -- a hold carries 0 reps
      // (it genuinely has none) and its seconds; a lift carries reps and no duration.
      reps: isDuration ? 0 : repsValue,
      // The last clamp before the wire, and it guards two things the controls can't: a hold
      // stopped the instant it started (0 elapsed), and a draft persisted by a build that
      // predates the floor. Sending 0 is a 400, and a definitive 4xx discards the queued write
      // for good rather than bouncing it back to be fixed.
      durationSeconds: isDuration ? Math.max(MIN_HOLD_SECONDS, loggedDuration) : null,
      ...distanceOf({ distance: shownDistance, distanceUnit }),
      tempId,
      idempotencyKey: newId(),
      clientLoggedAt: new Date().toISOString(),
      timeZone: deviceTimeZone(),
      routineRun: editingSessionId ? null : routineRun,
      ...(warmingUp ? { warmup: true } : {}),
    };
    if (userOwnsDraft) commitDraft({ source: 'logged' });
    logSetMutation.mutate(logged);
    const setNumber = displaySets.filter((set) => isWorkingSet(set) !== warmingUp).length + 1;
    showLogged(setNumber, warmingUp ? 'Warm-up logged' : `Set ${setNumber} logged`);
    // The variables, so a timed routine's player can mark its step saved (LogTab).
    onSetLogged?.(logged);
    return ack;
  }

  const deleteSetMutation = useDurableMutation({ mutationKey: DELETE_SET_MUTATION_KEY });

  function handleDeleteSet(set) {
    onSetDeleted?.(set);
    // Optimistically remove the row so it disappears immediately (offline too). Guarded on
    // contextSessionId because a set logged before any session exists yet (pendingBeforeSession)
    // was never written into this cache in the first place -- nothing to strip there.
    if (contextSessionId) {
      patchSessionSets(queryClient, contextSessionId, exercise.id, (rows) => rows.filter((s) => s.id !== set.id));
    }
    if (set.optimistic) {
      // Not yet synced -- no confirmed server row, only a still-pending create. deleteQueuedSet
      // cancels it if it provably never left the device, and otherwise queues a real delete behind
      // it, since a create that may have reached the server cannot be un-sent (offlineSetEdits.js).
      deleteQueuedSet(queryClient, set.id, { personId, exerciseId: exercise.id, sessionId: contextSessionId });
      return;
    }
    // Durable mutation reconciles sets/PRs/History on sync and treats a replay 404 (already
    // deleted) as success. NOT awaited on the network -- awaiting would hang the confirm dialog
    // while the mutation is paused offline; the local cache removal above is synchronous, so the
    // dialog closes right away.
    deleteSetMutation.mutate({
      setId: set.id,
      personId,
      sessionId: contextSessionId,
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      row: set, // put back if this is discarded before it is sent
      // So the workout bar doesn't take a set off its count for it (hooks/useLastExercise.js).
      ...(isWorkingSet(set) ? {} : { warmup: true }),
    });
    // Re-arm the volume-celebration latch for this exercise. Editing a set down (or deleting one)
    // can LOWER the all-time session-volume record, and the latch holds the value last celebrated
    // -- left alone it would suppress every genuine new record below that old high-water mark, for
    // good, since it is persisted. See PERSON_DEFAULTS.volumePrCelebrated.
    clearVolumePrCelebrated(exercise.id);
  }

  // A tap on a set's number. Like an edit, it can lower the volume record, so the latch goes too.
  function handleMarkWarmup(set) {
    const warmup = isWorkingSet(set);
    markWarmup(queryClient, set, warmup, { personId, sessionId: contextSessionId, exerciseId: exercise.id, exerciseName: exercise.name });
    onSetMarked?.(set, warmup);
    clearVolumePrCelebrated(exercise.id);
    if (warmup) {
      noteWarmupUsed(account?.id);
      setWarmupsUsed(true);
    }
  }

  // Never broken inside the date ("Dec / 20").
  const lastLabel = shownLast ? formatDateLabel(toLocalDateStr(shownLast.startedAt)).replaceAll(' ', '\u00a0') : '';
  // Both read effectiveBest, not summary.best -- the card and the pills must agree with each other
  // and with the rows on screen, in every connectivity mode.
  //
  // A hold has no est. 1RM (BestDto sends null), so the card names the record it actually has:
  // the longest time. Rendering "null lb" would be the "0 lb column" mistake bodyweightOnly
  // already avoids on the records table.
  //
  // A bodyweight best is the same mistake in reps: Epley collapses to 0 at a weight of 0, so the
  // card read "0 lb  (0lb×10)" under "Est. 1RM". Its record is the most reps, so it says that.
  const bestText = !effectiveBest
    ? 'No PR yet'
    : effectiveBest.durationSeconds != null
      ? formatRestTime(effectiveBest.durationSeconds)
      : Number(effectiveBest.weight) === 0
        ? `${effectiveBest.reps} ${effectiveBest.reps === 1 ? 'rep' : 'reps'}`
        : assistedLoad
          ? `${effectiveBest.weight} ${effectiveBest.unit}`
          : `${effectiveBest.est1rm} ${effectiveBest.unit}`;
  // What the number doesn't say, on a line of its own under it: the set behind an estimate, or the load a
  // hold was done with. "from" goes where the card is narrow (index.css, .best-set-from).
  const bestSetText = !effectiveBest || !(Number(effectiveBest.weight) > 0)
    ? null
    : effectiveBest.durationSeconds != null
      ? `with ${effectiveBest.weight} ${effectiveBest.unit || 'lb'}`
      : assistedLoad
        ? `× ${effectiveBest.reps}`
        : <><span className="best-set-from">from </span>{formatSetSpaced(effectiveBest)}</>;
  // No "Best" prefix -- the record's own colour already reads as a best against the plain "Last
  // time" beside it, and the word was pushing the date onto its own wrapped line on iPhone
  // portrait once a name like "Est. 1RM" and a date both had to fit ("Best · Est. 1RM · Sep 12").
  // Named by the record the best set actually holds, through the same helper History's badge and
  // the PR overlay use, so the three cannot call one record different things.
  // Before any set: name the record a first set will actually take -- reps on a bodyweight
  // exercise, where "Est. 1RM" promised a weight-based number that would never appear.
  // Cardio with a distance holds two records, each with its own day (`distanceRecords`).
  const bestCardLabel = hasDistanceRecord ? 'Personal records' : effectiveBest
    ? est1rmLabelForSet(effectiveBest)
    : isDuration
      ? 'Longest time'
      : bodyweightLoad
        ? 'Most reps'
        : assistedLoad
          ? 'Least help'
          : 'Est. 1RM';
  // The same pair `lastLabel` uses above -- toLocalDateStr first, because slicing a UTC ISO string
  // directly lands on the wrong day either side of midnight (see utils/datetime.js).
  const bestDateLabel = !hasDistanceRecord && effectiveBest?.sessionStartedAt
    ? // A workout counts for the day it began, but the one still going is now, also just after midnight.
      !editingSessionId && liveSession && Date.parse(effectiveBest.sessionStartedAt) === Date.parse(liveSession.startedAt)
      ? 'Today'
      : formatDateLabel(toLocalDateStr(effectiveBest.sessionStartedAt))
    : '';

  // In the unit being logged now, so the record and the box below it compare at a glance.
  const distanceRecords = hasDistanceRecord
    ? ['longestDistance', 'bestPace']
        .filter((type) => distanceBests[type])
        .map((type) => {
          const best = bestInUnit(distanceBests[type], distanceUnit);
          return {
            type,
            value: type === 'longestDistance' ? formatDistance(best.distance, best.distanceUnit) : formatPace(distanceBests[type], distanceStyle, distanceUnit),
            name: type === 'longestDistance' ? 'Longest distance' : paceRecordName(distanceStyle),
            date: best.sessionStartedAt ? formatDateLabel(toLocalDateStr(best.sessionStartedAt)) : '',
          };
        })
    : null;

  // The nudge under the steppers: how much more the numbers ON SCREEN need before they take a
  // record, or -- once they already would -- that they already do.
  //
  // This is the highest-leverage thing on the screen because it is actionable at the moment of
  // action: it answers "is this set worth one more rep" before the set, not after it. It is
  // derived during render from effectiveBest -- which already folds in sets that have not synced
  // -- so it works in every connectivity mode by one code path, with no fetch behind it.
  //
  // ⚠️ IT NAMES THE RECORD, and the name is not always "Est. 1RM". This measures
  // comparableValue, which substitutes a rep count at weight 0 and seconds for a hold, so
  // est1rmLabelForSet supplies the right word for the draft on screen -- the same derivation the
  // badge on the row below and the celebration overlay use. .claude/rules/trends.md is explicit:
  // name all three cases, or name none. Unnamed, "1 more rep for a PR" was ambiguous against the
  // other record types the app now marks -- it never meant top weight or volume, and said so
  // nowhere.
  //
  // ⚠️ THE ARRIVED CASE IS THE WHOLE POINT OF THE FIRST BRANCH. The rep search below
  // starts at gap = 1 and never tested the CURRENT numbers, so once the draft already beat the
  // record it still reported "1 more rep for a PR" -- the count never reached zero, and no number
  // of extra reps ever made it say so. The duration branch always had this guard; the rep branch
  // did not.
  //
  // Bounded to REACHABLE gaps on purpose. "23 more reps for a PR" is not encouragement, it is a
  // reminder of how far off you are, and it would be on screen for every warm-up set of every
  // exercise. Silence is the right answer far more often than a number is.
  const prHint = (() => {
    if (warmingUp) return null; // never a record
    if (inFirstWorkout) {
      if (missing || holdRunning) return null;
      const draft = isDuration
        ? { weight: Number(weightValue) || 0, reps: 0, durationSeconds: durationValue, unit: defaultUnit }
        : { weight: Number(weightValue) || 0, reps: Number(repsValue) || 0, unit: defaultUnit };
      const withDistance = distanceStyle ? { ...draft, ...distanceOf({ distance: shownDistance, distanceUnit }) } : draft;
      return bestTodayHint(marked(withDistance), displaySets);
    }
    // A set with a distance is held to its distance and pace, as its badges are.
    if (distanceStyle && shownDistance > 0) {
      if (holdRunning) return null;
      return distancePrHint({ distance: shownDistance, distanceUnit, durationSeconds: shownDuration }, distanceBests, distanceStyle);
    }
    if (!effectiveBest || missing) return null; // nothing to beat yet, or nothing to beat it with
    // While the timer runs, the hold is as long as the timer says, whatever the box said before.
    const heldSeconds = holdRunning ? runningHoldElapsed : durationValue;
    // The draft as a set, so both the measure and its NAME come from the same place the row badge
    // and the celebration read.
    const draftSet = marked(isDuration
      ? { weight: Number(weightValue) || 0, reps: 0, durationSeconds: heldSeconds, unit: defaultUnit }
      : { weight: Number(weightValue) || 0, reps: Number(repsValue) || 0, unit: defaultUnit });
    const recordName = est1rmLabelForSet(draftSet);
    // "a Est. 1RM PR" is wrong and "an Longest time PR" is wrong; which one applies depends on the
    // record's name, which varies by set shape. Sounded from the first letter -- "Est." reads
    // "ess", so it takes "an".
    const article = /^[AEIOU]/.test(recordName) ? 'an' : 'a';
    // The celebration's own question, ties included: equal to the best with more weight on takes it.
    const takesIt = (set) => setPrTypes(set, { best: effectiveBest, bodyweightReps }).includes('est1rm');
    // A failed set (0 reps) is no record, whatever is on the bar.
    if (takesIt(draftSet)) {
      return { arrived: true, text: `This would be ${article} ${recordName} PR`, set: draftSet };
    }
    if (isDuration) {
      const seconds = heldSeconds;
      if (!Number.isFinite(seconds)) return null;
      const longest = comparableValue(effectiveBest);
      const needed = longest + (takesIt({ ...draftSet, durationSeconds: longest }) ? 0 : 1) - seconds;
      if (needed <= 0 || needed > MAX_HINT_SECONDS) return null;
      return { arrived: false, text: `${formatRestTime(needed)} longer for ${article} ${recordName} PR` };
    }
    const { reps } = draftSet;
    // ⚠️ Searched forward through comparableValue rather than solved algebraically, and both
    // reasons are load-bearing:
    //
    //   1. THE REP CAP MAKES A CLOSED FORM WRONG. Past EST_1RM_REP_CAP the estimate stops rising,
    //      so for a heavy enough record NO number of reps at this weight can beat it -- and the
    //      algebra would cheerfully report one anyway ("4 more reps for a PR" that is not).
    //      Walking the actual function finds nothing and stays silent, which is the truth.
    //   2. FLOATING POINT. 30 * (180 / 135 - 1) is 9.999999999999998, not 10, so a floor() lands
    //      one rep short and the hint under-counts by exactly one at every round number.
    //
    // At most MAX_HINT_REPS iterations, and it is automatically correct at weight 0 (where the
    // comparable IS the rep count) and for any future change to the formula.
    for (let gap = 1; gap <= MAX_HINT_REPS; gap += 1) {
      if (takesIt({ ...draftSet, reps: reps + gap })) {
        const noun = gap === 1 ? '1 more rep' : `${gap} more reps`;
        return { arrived: false, text: `${noun} for ${article} ${recordName} PR` };
      }
    }
    return null;
  })();

  // A week of a program with its own numbers has said how hard today is: an easy week asking for one more rep
  // argues with it. Numbers that would be a record already still say so.
  const calmPrHint = weekPlanned && !prHint?.arrived ? null : prHint;

  // What comes and goes above Log set, kept as it is while the button is being tapped: the hint, and the
  // summary cards or their placeholders. `noCards`: on the smallest phones, this device's History has already
  // filled the numbers in for an exercise never logged, so no card is coming and the placeholders go at once.
  // Waiting for the summary, they went from above a button already lit, which moved up 97px (nightly, 2026-12-27).
  const hasCards = cardPages.length > 0 || !!effectiveBest || !roomOnlyForLogSet;
  // Beside a target it is there from the start too: coming in with the first set, it narrowed the target's pills
  // into another row. On the smallest phones the target has the card to itself until then.
  const showsRecord = !!effectiveBest || !target || !roomOnlyForLogSet;
  const { shown: above, hold: holdAbove } = useHeldDuringTap({ prHint: calmPrHint, ready, hasCards, noCards: noneEarlier && !hasCards });
  const shownPrHint = above.prHint;

  // The smallest phones stack the numbers, and the tour's card can't fit beside those and Log set both.
  const tourNumbersOnly = useMediaQuery('(max-width: 374px) and (max-height: 639px)');
  // Which size the two numbers share on a phone (index.css, .stepper-pair--distance).
  const distancePairClass = !distanceStyle
    ? ''
    : ` stepper-pair--distance${distancePairSize(formatDistanceNumber(shownDistance), displayedDuration)}`;

  return (
    <div>
      <div className="exercise-detail-grid">
        <div className="exercise-detail-main">
          {/* Everything about the exercise, apart from the card that logs it: a phone on its side puts the
              two side by side (index.css). */}
          <div className="exercise-detail-about">
          {/* The exercise's picture, then its name (2026-12-16). The icons moved off this line into
              the strip below (decided 2026-11-06), so the name shares it only with the picture,
              which is about two lines of the name tall: a long name wraps beside it. The picture is
              a fixed box drawn from the props, so nothing here waits on data or moves the steppers.
              Tapping it opens the About sheet; it is a pointer shortcut only (out of the tab order
              and hidden from screen readers), because the strip's About button is the named way
              there, and a second "About this exercise" would collide with it in tests. */}
          <div className={`exercise-detail-top${exercise.name.length > LONG_NAME ? ' exercise-detail-top--long' : ''}${exercise.name.length > LONGEST_NAME ? ' exercise-detail-top--longest' : ''}`}>
          <div className="exercise-detail-top-inner">
          <div className="exercise-detail-head">
            <button
              type="button"
              className="exercise-detail-picture pressable"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => setShowAboutSheet('about')}
            >
              <ExerciseThumb exercise={exercisePicture} />
            </button>
            <div className="exercise-detail-name">
              {exercise.name}
              {swap?.insteadOf && <span className="exercise-detail-instead">Instead of {swap.insteadOf}</span>}
            </div>
            {/* The star beside the name (Duet loop 4). Favoriting writes to person_exercise, so it
                belongs to whoever's screen this is. ReadOnlyWrap nests INSIDE any offline wrapper by
                convention -- here there is none, because favoriting is a durable outbox write. */}
            <ReadOnlyWrap personId={personId}>
              <IconButton
                onClick={handleToggleFavorite}
                label={exercise.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                icon={exercise.isFavorite ? IconStarFilled : IconStar}
                tone={exercise.isFavorite ? 'accent' : 'default'}
                className="exercise-detail-star"
              />
            </ReadOnlyWrap>
          </div>
          <ExerciseAboutStrip
            muscles={muscles}
            tags={exercise.tags}
            onOpen={() => setShowAboutSheet('about')}
            end={
              swap && (
                <Button variant="ghost" size="sm" className="exercise-swap" onClick={swap.onOpen}>
                  <IconSwap size={16} />
                  Swap
                </Button>
              )
            }
            actions={<>
            {/* Labeled 40px buttons (Duet loop 4), replacing a row of icons. Each keeps its old
                accessible name verbatim as its aria-label -- e2e selects them by "Show how-to
                video", "Edit note for this workout" and "Customize this exercise" -- and shows a
                short word. No How-to button without a video or a bar to load.
                Not wrapped: watching a video is not a write, so it is anyone's to do on any screen.
                ⚠️ No label here may contain "Done" (or any other label on this screen): Playwright
                matches names by substring, and "Watch how it's done" broke every spec that clicks
                the past-workout frame's "Done" the day exercises got real videos. */}
            {(video || showsPlates(plateExercise)) && (
              <button type="button" className="exercise-action pressable" onClick={() => setShowAboutSheet('video')} aria-label="Show how-to video">
                <IconPlay size={16} />
                How-to
              </button>
            )}
            <ReadOnlyWrap personId={personId}>
              <button
                type="button"
                className={`exercise-action pressable${sessionNote ? ' exercise-action--on' : ''}`}
                onClick={() => setShowSessionNoteModal(true)}
                aria-label={sessionNote ? 'Edit note for this workout' : 'Add a note for this workout'}
              >
                <IconNote size={16} />
                Note
              </button>
            </ReadOnlyWrap>
            {/* Disabled until the exercise exists on the server. Everything behind this button is a
                Tier-3 write that posts the exercise id straight to `api/*` -- rename, tags, setup
                fields, delete -- and none of them resolve a temp id (unlike the durable writes,
                which go through requireResolvedExerciseId). Against `temp-exercise-<uuid>` the
                request 404s and the change silently does not happen: the field you just added
                simply never appears.
                Disabling the ENTRY POINT rather than locking the modal's controls is the same call
                OfflineDisabledWrap makes for the other Tier-3 entry points, and it is what
                AppShellSkeleton's disabled account control does for the same reason -- a disabled
                button fails Playwright's actionability check, so a click waits for the exercise to
                sync instead of firing at an id the server has never seen.
                Reachable online only since the create stopped waiting on a refetch before opening
                this screen (#186); offline it was always reachable, and always broken. */}
            {/* Everything inside the modal is a per-person write (standing note, tags, setup
                fields -- PersonExerciseController, personScoped), so on somebody else's screen all
                of it 403s. Its two neighbours above were wrapped and this was not, which left a
                live button between two greyed ones opening a modal where nothing could save.
                Disabled rather than hidden, unlike the rename controls inside: this one you CAN do,
                by switching to your own person. Nothing is lost by blocking the entry point --
                the tags and the standing note are both rendered inline just below. */}
            <ReadOnlyWrap personId={personId}>
              <button
                type="button"
                className="exercise-action pressable"
                onClick={() => setShowConfigureModal(true)}
                aria-label="Customize this exercise"
                disabled={isTempExerciseId(exercise.id)}
                data-tour-anchor={TOUR_ANCHORS.CUSTOMIZE_EXERCISE}
              >
                <IconSliders size={16} />
                Customize
              </button>
            </ReadOnlyWrap>
            </>}
          />
          </div>
          </div>
          {/* Second entry point to the same modal -- wrapping only the "..." button would be
              cosmetic. */}
          {exercise.note && (
            <ReadOnlyWrap personId={personId}>
              <button onClick={() => setShowConfigureModal(true)} className="pressable" style={pinnedNoteStyle}>
                <IconPin size={14} style={{ flexShrink: 0, marginTop: 2, color: 'var(--color-faint)' }} />
                <span>{exercise.note}</span>
              </button>
            </ReadOnlyWrap>
          )}

          {stepNote?.trim() && (
            <p style={stepNoteStyle}>
              <IconNote size={14} style={{ flexShrink: 0, marginTop: 2, color: 'var(--color-faint)' }} />
              <span>
                <span className="sr-only">Step note: </span>
                {stepNote.trim()}
              </span>
            </p>
          )}

          {sessionNote && (
            <button onClick={() => setShowSessionNoteModal(true)} className="pressable" style={sessionNoteStyle}>
              <IconNote size={14} style={{ flexShrink: 0, marginTop: 2, color: 'var(--color-accent)' }} />
              <span>{sessionNote}</span>
            </button>
          )}

          {customFields.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
              {customFields.map((field) => {
                const value = field.value || '';
                return (
                  <button key={`custom-${field.id}`} onClick={() => setEditingCustomField(field)} style={setupPillStyle(value)}>
                    {value ? `${field.name}: ${value}` : `${field.name}: set`}
                  </button>
                );
              })}
            </div>
          )}

          {!above.ready && !above.noCards && (
            // The lines an exercise with nothing logged shows, as big as their words. Bars of a fixed height were
            // 34px taller on a 320px screen, so Log set jumped up under the thumb when the numbers loaded.
            <div className="summary-card-frame">
              <div className="summary-cards-grid">
                <div className="summary-card">
                  <CardLabel name={<Skeleton text="Last time" />} />
                  <div className="summary-card-value" style={{ fontWeight: 'var(--weight-bold)' }}><Skeleton text="No sets yet" /></div>
                  <CardDateRoom />
                </div>
                <div className="summary-card summary-card--record is-empty">
                  <CardLabel name={<Skeleton text={bestCardLabel} />} />
                  <div className="summary-card-value summary-record-value">
                    <Skeleton text="No PR yet" />
                    {!isDuration && !bodyweightLoad && <Reserved className="best-set"> 0</Reserved>}
                  </div>
                  <CardDateRoom />
                </div>
              </div>
            </div>
          )}

          {/* ⚠️ A PRESCRIPTION, NEVER A LIMIT, here and on the Target page below. Nothing validates a
              logged set against these numbers and nothing should: a client who lifts more than
              prescribed has had a good day, not made a mistake, and the app arguing with the gym floor
              is the one thing a logging-first product must not do. This line is a timed routine's, whose
              numbers the player and its review fill in, so it only says them. */}
          {targetLabel && (
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 'var(--space-1)',
                fontSize: 'var(--text-sm)',
                color: 'var(--color-muted)',
                marginBottom: 'var(--space-2)',
              }}
            >
              <span style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--color-accent-text)' }}>
                Target
              </span>
              <span>{targetLabel}</span>
            </div>
          )}

          {/* On a brand-new exercise too, saying "No sets yet" and "No PR yet" (Nate, 2026-12-29): drawn
              with the first set instead, they pushed Log set down under the thumb that had just tapped it.
              Only the smallest phones still wait (`roomOnlyForLogSet`). */}
          {above.ready && above.hasCards && hasCards && (
            <div className="summary-card-frame">
            <div className={`summary-cards-grid${showsRecord ? '' : ' summary-cards-grid--alone'}`}>
              <div className={cardPages.length > 1 ? 'summary-card summary-card--paged' : 'summary-card'}>
                {cardPages.length > 1 ? (
                  <>
                    {/* Its pages side by side in a horizontal scroll-snap strip: a swipe (or a
                        trackpad's sideways scroll) moves between them natively, and all of them
                        stretch to the tallest one, so switching never moves the steppers below.
                        The button in the corner is the visible, clickable half -- dots say "there
                        are more of these", the accent chevron says "tap" and which way the next
                        one is (back to the first from the last). Bare muted dots were not recognized as a control; keep the chevron.
                        (Why it has no fill: index.css, .summary-card-pager-btn.) */}
                    <button
                      type="button"
                      className="summary-card-pager-btn pressable"
                      onClick={() => showLastCardPage(nextCardPage)}
                      aria-label={`Show ${cardPages[nextCardPage].name.toLowerCase()}`}
                    >
                      <span className="summary-card-dots" aria-hidden="true">
                        {cardPages.map(({ view }, page) => (
                          <span key={view} className={page === lastCardPage ? 'is-active' : undefined} />
                        ))}
                      </span>
                      {nextCardPage === 0 ? <IconChevronLeft size={14} /> : <IconChevronRight size={14} />}
                    </button>
                    <div ref={lastCardPagerRef} className="summary-card-pager" onScroll={handleLastCardScroll}>
                      {cardPages.map(({ view, name, session }, page) => {
                        const isBest = view === 'bestVolume';
                        const hidden = page !== lastCardPage;
                        if (view === 'target') {
                          return (
                            <div key={view} className="summary-card-page" aria-hidden={hidden || undefined} inert={hidden || undefined}>
                              <TargetPage target={target} unit={defaultUnit} logged={targetSetsLogged} offer={targetOffer} paged />
                            </div>
                          );
                        }
                        return (
                          <div
                            key={view}
                            className="summary-card-page"
                            aria-hidden={hidden || undefined}
                            inert={hidden || undefined}
                          >
                            <div style={{ ...cardLabelStyle, paddingRight: 'var(--space-8)' }}>{name}</div>
                            {/* The best-volume day is usually the many-sets one, and one pill per
                                set stacks a column down a half-width card. Collapsed into runs, as
                                the PRs board shows this same record. */}
                            <CappedSetPills
                              key={exercise.id}
                              sets={session.sets}
                              collapseRuns={isBest}
                              distanceStyle={distanceStyle}
                            />
                            {/* The date lives here rather than on the label, which has to share
                                its row with the pager pill -- and beside it the total, which is
                                what "best volume" is best at. */}
                            <div className="summary-card-caption">
                              {formatDateLabel(toLocalDateStr(session.startedAt))}
                              {captionVolume(session.sets, cardVolumeKind, defaultUnit)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : target ? (
                  <TargetPage target={target} unit={defaultUnit} logged={targetSetsLogged} offer={targetOffer} />
                ) : (
                  <>
                    <CardLabel name="Last time" date={lastLabel}>
                      {/* The last session IS the volume record, so there is no second page to
                          offer -- say so instead, with the glyph History's volume badge uses. */}
                      {lastIsBestVolume && (
                        <span
                          role="img"
                          aria-label="Also your best volume"
                          title="Also your best volume"
                          style={{ marginLeft: 'var(--space-1)', verticalAlign: 'middle', display: 'inline-flex' }}
                        >
                          <PrBadge type="sessionVolume" size={11} />
                        </span>
                      )}
                    </CardLabel>
                    {shownLast ? (
                      <CappedSetPills key={exercise.id} sets={shownLast.sets} distanceStyle={distanceStyle} />
                    ) : (
                      <div className="summary-card-value" style={{ fontWeight: 'var(--weight-bold)' }}>No sets yet</div>
                    )}
                    {!lastLabel && <CardDateRoom />}
                  </>
                )}
              </div>
              {/* The record's color only once there IS a record: "No PR yet" in it read as a record
                  (1.5 test pass). */}
              {showsRecord && (
              <div className={`summary-card summary-card--record${effectiveBest ? '' : ' is-empty'}`}>
                {/* A best merged from a set that predates this field (a query cache written before it shipped) has no date. */}
                <CardLabel name={bestCardLabel} date={bestDateLabel} />
                {distanceRecords ? (
                  <ul className="distance-records">
                    {distanceRecords.map((record) => (
                      <li key={record.type}>
                        <PrBadge type={record.type} size={14} />
                        <span className="sr-only">{record.name}</span>
                        <b>{record.value}</b>
                        <span>{record.date}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="summary-card-value summary-record-value">
                    {bestText}
                    {bestSetText && <span className="best-set"> {bestSetText}</span>}
                    {!effectiveBest && !isDuration && !bodyweightLoad && <Reserved className="best-set"> 0</Reserved>}
                  </div>
                )}
                {!bestDateLabel && !distanceRecords && <CardDateRoom />}
              </div>
              )}
            </div>
            {shownLast?.note && (
              <LastWorkoutNote
                key={exercise.id}
                note={shownLast.note}
                hidden={cardPages.length > 1 && cardPages[lastCardPage].view !== 'last'}
              />
            )}
            </div>
          )}

          </div>

          {/* One raised card: the numbers and the button that logs them (Duet loop 4). `data-ready`
              is the moment the summary cards would draw (`ready`): e2e's tapLogSet waits on it,
              since the smallest phones draw no cards for a brand-new exercise. */}
          <div className="log-entry-card" data-ready={ready ? 'true' : 'false'} data-tour-anchor={tourNumbersOnly ? undefined : TOUR_ANCHORS.SET_ENTRY}>
            <div className={`stepper-pair${isDuration ? ' stepper-pair--time' : ''}${distancePairClass}`} data-tour-anchor={tourNumbersOnly ? TOUR_ANCHORS.SET_ENTRY : undefined}>
              {/* A bodyweight move shows only its reps (or time) until "+ Add weight" below, or
                  until there is added weight to show (Duet loop 5, N32). */}
              {distanceStyle ? (
                // Always there, not behind a "+ Add distance": a control you have to find is one most
                // people never use. Left empty, the set is a time, as it always was.
                <WeightRepsStepper
                  label={distanceLabel(distanceUnit)}
                  unit={distanceUnit}
                  hideLabel
                  value={shownDistance}
                  displayValue={shownDistance == null ? undefined : formatDistanceNumber(shownDistance)}
                  typedValue={shownDistance ?? ''}
                  onDec={() => changeDistance(stepDistance(shownDistance, distanceUnit, -1))}
                  onInc={() => changeDistance(stepDistance(shownDistance, distanceUnit, 1))}
                  onChange={changeDistance}
                  atMin={shownDistance == null}
                  max={DISTANCE_MAX[distanceUnit]}
                />
              ) : showWeightStepper && (
              <WeightRepsStepper
                label={weightLabel(loadType, defaultUnit)}
                unit={weightUnitText}
                hideLabel
                highlight={needsWeight}
                onTypingChange={setWeightTyping}
                // Null, not 0: "we have no history for this exercise" and "you are lifting
                // zero" are different claims, and only one of them is ours to make.
                // WeightRepsStepper renders a null value as an em dash.
                value={shownWeight}
                onDec={decWeight}
                onInc={incWeight}
                // Clamped like the - button is. parseFloat happily returns -50 for a typed "-50",
                // and the backend answers a negative weight with a 400 -- which shouldRetryWrite
                // treats as terminal, so an offline-queued set would be DISCARDED rather than
                // corrected. Refusing the number here costs nothing; refusing it at the wire costs
                // the set.
                // And capped at the column (FIELD_LIMITS.maxWeight) for the same reason: over it
                // the server answers 400 and the queued set is lost (Duet, 2026-12-18).
                onChange={changeWeight}
                atMin={weightValue <= 0}
                max={FIELD_LIMITS.maxWeight}
              />
              )}
              {/* The second stepper is the whole feature: same control, same layout, only its
                  meaning changes with the exercise. A hold shows m:ss -- the same shape the timer
                  and every set row use, so a duration never changes format between entering it
                  and reading it back -- and tapping the value opens the min/sec wheel rather than
                  a keyboard that has no colon on it.

                  onPick is suppressed while a hold is running: the field is then a live readout of
                  the timer, and opening a picker onto a number that is moving underneath it has no
                  coherent answer for what happens when you let go. Stop, then adjust. */}
              <WeightRepsStepper
                label={isDuration ? 'Time' : 'Reps'}
                // Named under its number only beside a distance, where a bare second number would be a puzzle.
                unit={isDuration ? (distanceStyle ? 'time' : undefined) : 'reps'}
                hideLabel
                highlight={needsReps && (repsEmptied || repsTyping === 'empty')}
                value={isDuration ? displayedDuration : shownReps}
                displayValue={isDuration && displayedDuration != null ? formatRestTime(displayedDuration) : undefined}
                onPick={isDuration && !holdRunning ? () => setShowDurationPicker(true) : undefined}
                onDec={decSecond}
                onInc={incSecond}
                onChange={changeSecond}
                whole={!isDuration}
                onTypingChange={isDuration ? undefined : setRepsTyping}
                max={isDuration ? undefined : FIELD_LIMITS.maxReps}
                // Reps dims at 0 because another - genuinely does nothing there. Time deliberately
                // does NOT: on this screen there is no value where - is inert -- from blank it
                // jumps to durationValue's ?? 30 default -- so dimming it would be a lie.
                // Cardio with a distance has no default to jump to, so there - at blank is inert.
                atMin={isDuration ? !!distanceStyle && needsTime : repsValue <= 0}
                // ...but a HELD - on Time floors one step above blank and stops there. Stepping off
                // the bottom to blank stays reachable by a deliberate tap (that invariant is
                // load-bearing -- see .claude/rules/log-screen.md), while a finger held down can't
                // land on a blank field that Log set then waits on. The two answers
                // differ here and only here, which is why floor is its own prop.
                holdFloor={isDuration ? durationValue <= DURATION_STEP : repsValue <= 0}
                // While a hold timer runs this field is a live readout of elapsed seconds, so it
                // changes on its own: neither of the hook's stop conditions could ever fire and a
                // held - would repeat indefinitely into a draft that Stop overwrites anyway. Same
                // reasoning as onPick's suppression above.
                repeatOnHold={!holdRunning}
              />
            </div>
            {distanceStyle && showWeightStepper && (
              <WeightRepsStepper
                label={weightLabel(loadType, defaultUnit)}
                unit={weightUnitText}
                hideLabel
                highlight={needsWeight}
                onTypingChange={setWeightTyping}
                value={shownWeight}
                onDec={decWeight}
                onInc={incWeight}
                onChange={changeWeight}
                atMin={weightValue <= 0}
                max={FIELD_LIMITS.maxWeight}
              />
            )}
            {distanceStyle && (
              <p className="log-pace" aria-live={holdRunning ? 'off' : 'polite'}>
                {pace ? (
                  <>
                    <b>{pace.value}</b> {pace.unit}
                  </>
                ) : holdRunning ? (
                  'Stop fills in the time'
                ) : shownDistance == null ? (
                  `Add a distance to see your ${paceWord(distanceStyle)}`
                ) : (
                  `Add a time to see your ${paceWord(distanceStyle)}`
                )}
              </p>
            )}
            {!showWeightStepper && !distanceStyle && (
              <div className="add-weight-row">
                <ReadOnlyWrap personId={personId}>
                  <button type="button" className="add-weight-link pressable" onClick={() => setAddWeightFor(exercise.id)}>
                    + Add weight
                  </button>
                </ReadOnlyWrap>
              </div>
            )}
            {/* Directly under the field it fills -- the timer is a hands-free way to enter a
                number, not a second way to log a set. Stopping writes the elapsed seconds into the
                draft and nothing else; "Log set" below stays the one primary action on every
                exercise, which is why this screen still has exactly one variant="primary".

                variant="dark", NOT secondary: this card is already --color-surface with a
                --color-border edge, and .btn-secondary is that exact pair -- so a secondary button
                here is surface-on-surface and reads as a label rather than a control. `dark` is a
                solid soft charcoal, unmistakably tappable and unmistakably not the accent action.
                .hold-timer-button makes it shorter than Log set, so there is one big button here and
                not two (Nate picked it from five looks, 2026-12-26). */}
            {isDuration && (
              <div style={{ marginBottom: 'var(--space-3)' }}>
                <ReadOnlyWrap personId={personId}>
                <Button onClick={handleToggleHold} variant="dark" size="lg" fullWidth className={`hold-timer-button${holdRunning && nextTarget?.targetSeconds <= runningHoldElapsed ? ' hold-timer-button--reached' : ''}`} aria-label={holdRunning ? 'Stop timer' : undefined}>
                  {holdRunning ? <IconStop size={20} /> : <IconTimer size={20} />}
                  {holdRunning ? `Stop timer · ${formatRestTime(runningHoldElapsed)}` : 'Start timer'}
                </Button>
                </ReadOnlyWrap>
              </div>
            )}
            {/* The nudge, directly above the button it is about. Rendered only when it has
                something to say, so it costs no permanent space.
                ⚠️ It must not arrive during a tap on Log set. A typed number counts once its box is left,
                and going straight from the keys to Log set does that: the chip came in, pushed the button
                out from under the finger, and the set was not logged (useHeldDuringTap). */}
            {/* A small chip in the record tint (Duet loop 4). */}
            {shownPrHint && (
              <div role={holdRunning ? undefined : 'status'} className="pr-hint-chip">
                {/* The glyph appears only once the draft HAS the record, so the line reads as the
                    same event the row below is about to show -- same icon, same tint. While still
                    counting down it stays text-only; a record glyph over a set you have not done
                    yet would be claiming something untrue. */}
                {shownPrHint.arrived && <PrBadge type={shownPrHint.type ?? 'est1rm'} set={shownPrHint.set} size={14} />}
                {shownPrHint.text}
              </div>
            )}
            {/* The screen's one primary action, and the only place size="lg" is used on
                this screen. That isn't just emphasis: at --text-xl/700 the white label
                clears the AA Large threshold, which is what lets this button keep the
                brand accent rather than the darker --color-accent-strong the smaller
                filled buttons need. It's also the easiest thing on the page to hit
                mid-set, which is the whole point. */}
            {/* The screen's one primary action, and the one that matters most here: a member
                must never be able to log a set onto somebody else's history. */}
            <ReadOnlyWrap personId={personId}>
            <Button
              onPointerDown={holdAbove}
              onClick={() => handleLogSet()}
              variant="primary"
              size="lg"
              fullWidth
              disabled={missing}
              className={`log-set-button${missingLabel ? ' btn--asks' : ''}`}
            >
              <span className={`log-set-label${loggedNow ? ' log-set-label--logged' : ''}`}>
                {missingLabel ?? (editingStartedAt ? <AddSetTo startedAt={editingStartedAt} /> : activePersonFirstName ? `Log set for ${activePersonFirstName}` : 'Log set')}
              </span>
              {/* For a second, the button says what it just did, where the eyes already are. Drawn over
                  its words and not read out: the button keeps its name, and the next set can be logged
                  at once. The words are drawn by the CSS (attr), so the row below stays the only
                  "Set 3" in the page's text, which is what tests find it by. */}
              {loggedNow && (
                <span
                  key={loggedNow.setNumber}
                  className="log-set-logged"
                  data-words={loggedNow.words}
                  aria-hidden="true"
                >
                  <IconCheck size={20} />
                </span>
              )}
            </Button>
            </ReadOnlyWrap>
            {/* Only while a first set's weight is missing (needsWeight above): how to log one with
                nothing in your hands. Plain text UNDER the button, decided with Nate 2026-11-25. It
                was a "No weight, just bodyweight" ghost button ABOVE it, which read as plain text
                anyway (TestFlight 1.4) and, when it went away, moved Log set up under the thumb.
                Below, it moves nothing above it; typing 0 is the same act as any other weight. */}
            {needsWeight && weightHint && <p className="first-set-weight-hint">{weightHint}</p>}
          </div>
        </div>

        <div className="log-sets-col">
          {/* Before the first set, on the two-column layout only, a quiet placeholder where the
              sets will go (Duet loop 4, the empty sets hand-off, option A). The CSS shows it only
              inside the media query that makes the two columns, so it can never appear on a
              stacked layout. Hidden while this session's sets load for the first time (isLoading,
              never isPending: a disabled query before a workout starts is pending forever, which
              would hide it exactly when it is needed). "No sets yet" is the Last time card's
              words, which tests look up, so this says something else. */}
          {pastSetsNeedSignal && (
            <>
              <div className="log-sets-heading">{setsHeading}</div>
              <p className="log-sets-need-signal">You need a signal to see these sets. They’re safe in History.</p>
            </>
          )}
          {displaySets.length === 0 && !sessionSetsQuery.isLoading && !pastSetsNeedSignal && (
            <div className="log-sets-empty">
              <div className="log-sets-heading">{setsHeading}</div>
              <div className="log-sets-placeholder">
                <span className="log-sets-placeholder-icon" aria-hidden="true">
                  <IconClipboardList size={18} />
                </span>
                <div>
                  <div className="log-sets-placeholder-title">Nothing logged yet</div>
                  <div className="log-sets-placeholder-body">
                    {activePersonFirstName ? `${activePersonFirstName}'s sets` : 'Your sets'} show up here as you log them.
                  </div>
                </div>
              </div>
            </div>
          )}
          {/* Not gated on `ready` -- displaySets (optimistic rows + sessionSets) is already
              fully available independent of summaryQuery/customFieldsQuery, so a slow/hanging
              past-sets/PR read must never hold back a set the user just logged. Only the summary
              cards above legitimately wait on `ready`. */}
          {displaySets.length > 0 && (
            <>
              <div className="log-sets-heading">
                <span>{pastSetsNeedSignal ? 'Added now' : setsHeading}</span>
                {/* Until they have done it once on this device. Not over a hold or a run, which hardly ever has one. */}
                {canWrite && !warmupsUsed && !isDuration && displaySets.every(isWorkingSet) && (
                  <span className="log-sets-hint">Warm-up? Tap its number</span>
                )}
              </div>
              <div
                className="log-sets-list"
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '0 var(--space-5)',
                }}
              >
                {[...displaySets].reverse().map((set, i) => {
                  // displaySets is oldest-first (confirmed sets from the API, oldest first,
                  // with any pre-session placeholder(s) prepended since they're chronologically
                  // earliest) so "Set N" always labels a set's true chronological position --
                  // reverse only the rendering, not the numbering, so the most recently logged
                  // set shows on top.
                  const position = displaySets.length - i;
                  // Warm-ups have no number, so the set after two of them is set 1.
                  const warmup = !isWorkingSet(set);
                  const setNumber = displaySets.slice(0, position).filter(isWorkingSet).length;
                  // prMarksForSession is index-aligned to displaySets (oldest-first); this list is
                  // reversed for display only, so index back through the same arithmetic that
                  // produces position rather than reversing the marks too.
                  const prTypes = prMarksForSession[position - 1] || [];
                  // One identity for the row's whole life (setIdMap.js): its save and the list
                  // coming back update it in place, so it opens once (openSetRow.js).
                  const rowKey = setRowKey(set);
                  const saving = set.optimistic && !editableTempIds.includes(set.id);
                  return (
                    <div
                      key={rowKey}
                      ref={rowKey === justAddedSetId ? openSetRow : undefined}
                      className="log-set-row"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        minHeight: 56,
                        padding: 'var(--space-2) 0',
                        borderRadius: 'var(--radius-md)',
                        borderBottom: i < displaySets.length - 1 ? '1px solid var(--color-border)' : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                        {/* A numbered circle (Duet loop 4). "Set N" stays the row's text, for screen
                            readers and for the ~70 specs that find a row by it (and reach the row
                            through its parent, so both stay direct children here); the circle's
                            digit is decoration. */}
                        <SetNumber
                          number={setNumber}
                          warmup={warmup}
                          describedBy={`set-number-${rowKey} set-row-${rowKey}`}
                          // Also while it saves: a server waking up holds that for 15 seconds (lib/warmupMark.js).
                          onToggle={canWrite ? () => handleMarkWarmup(set) : null}
                        />
                        <span id={`set-number-${rowKey}`} className="sr-only">{warmup ? 'Warm-up set' : `Set ${setNumber}`}</span>
                        {/* Deliberately one text node. Styling the unit and the "x" down to
                            --color-muted would read better typographically, but it requires
                            splitting this into spans, and ~20 assertions in this component's
                            test file look the row up with getByText('135 lb x 8') -- which
                            concatenates only DIRECT text-node children -- and then navigate
                            to the row via .parentElement. Not worth destabilising the offline
                            set-handling and PR-badge coverage for a subtle refinement. */}
                        <div id={`set-row-${rowKey}`} style={{ fontSize: 'var(--text-lg)', fontWeight: warmup ? 'var(--weight-semibold)' : 'var(--weight-bold)', color: warmup ? 'var(--color-muted)' : 'var(--color-text)' }}>
                          {formatSetSpaced(set)}
                          {distanceStyle && hasDistance(set) && <span className="set-row-pace">{formatPace(set, distanceStyle)}</span>}
                        </div>
                        {warmup && <span className="set-row-warmup" aria-hidden="true">Warm-up</span>}
                        {prTypes.length > 0 && (
                          // The same glyphs, the same tint and the same accessible name History's
                          // set pills use -- one PrBadge, so a top-weight record cannot look like
                          // one thing here and another there. This was a green "PR" text token,
                          // which made green mean "record" on two screens while the other three
                          // used the warm palette, and which never said WHICH record fell.
                          //
                          // The set is passed so an est.-1RM record on a pull-up reads "most reps"
                          // and on a plank "longest time" -- see est1rmLabelForSet.
                          <span
                            title={prBadgeTitle(prTypes, set, distanceStyle)}
                            aria-label={prBadgeLabel(prTypes, set, distanceStyle)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}
                          >
                            {prTypes.map((type) => (
                              <PrBadge key={type} type={type} size={14} set={set} />
                            ))}
                          </span>
                        )}
                      </div>
                      {saving ? (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 'var(--space-2)',
                            fontSize: 'var(--text-sm)',
                            fontWeight: 'var(--weight-normal)',
                            color: 'var(--color-muted)',
                          }}
                        >
                          <span className="saving-dot" />
                          Saving&hellip;
                        </div>
                      ) : (
                        // A paused-offline (or transient-erroring) set -- still just a pending create
                        // in the outbox, no server row yet -- is just as editable/deletable as a
                        // synced one -- see offlineSetEdits.js. Delete cancels the pending create if it
                        // never left the device, and otherwise queues a real delete behind it.
                        //
                        // Icon buttons, not text links. As 13px text with padding: 0 these
                        // were ~16px tall and sat 14px apart -- Edit immediately beside a
                        // destructive Delete, which is a mis-tap waiting to happen with
                        // sweaty hands mid-set. Each now owns a 40px target.
                        // The labels stay exactly "Edit" and "Delete": ~40 e2e assertions
                        // select these by accessible name.
                        // The labels stay exactly "Edit" and "Delete" -- ReadOnlyWrap clones the
                        // control in place and adds no DOM node, so the ~40 e2e assertions that
                        // select these by accessible name are unaffected. Which set they are for is
                        // their description, read after the label.
                        <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
                          <ReadOnlyWrap personId={personId}>
                            <IconButton onClick={() => setEditingSet(set)} label="Edit" aria-describedby={`set-number-${rowKey} set-row-${rowKey}`} icon={IconPencil} tone="accent" />
                          </ReadOnlyWrap>
                          <ReadOnlyWrap personId={personId}>
                            <IconButton
                              onClick={() => openConfirm(
                                  'It will no longer count toward history, records or trends.',
                                  () => handleDeleteSet(set),
                                  // Names WHICH set, as the row does (1.5 test pass: "Delete this
                                  // set?" over a list of several said nothing about which).
                                  { title: `Delete ${warmup ? 'warm-up' : `set ${setNumber}`} (${formatSetSpaced(set)})?` },
                                )}
                              label="Delete"
                              aria-describedby={`set-number-${rowKey} set-row-${rowKey}`}
                              icon={IconTrash}
                              tone="danger"
                            />
                          </ReadOnlyWrap>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {editingCustomField && (
        <CustomFieldEditorModal
          personId={personId}
          exerciseId={exercise.id}
          field={editingCustomField}
          onClose={() => setEditingCustomField(null)}
          onSaved={() => {
            setEditingCustomField(null);
            refetchCustomFields();
          }}
          onDeleted={() => {
            setEditingCustomField(null);
            refetchCustomFields();
          }}
        />
      )}

      {/* One icon, one sheet: the strip's body opens the muscles, its play button the video. */}
      {showAboutSheet === 'video' && (
        <ExerciseVideoSheet
          exerciseName={exercise.name}
          video={video}
          showsPlates={showsPlates(plateExercise)}
          load={platesForWeight(weightValue, { exercise: plateExercise, unit: defaultUnit, account })}
          onClose={() => setShowAboutSheet(false)}
        />
      )}
      {showAboutSheet === 'about' && (
        <AboutSheet
          {...(canChangePicture
            ? { exercise, synced: !isTempExerciseId(exercise.id), canChangeVideo: !isMember, onSaved: patchCatalogRow }
            : { exerciseName: exercise.name })}
          picture={exercisePicture}
          muscles={muscles}
          bodyFigure={bodyFigure}
          onChooseFigure={setBodyFigure}
          muscleMap={muscleMap}
          onClose={() => setShowAboutSheet(false)}
          // An own exercise nobody has described yet: offer to describe it, through Customize (the
          // one place muscles are edited). Not for library exercises, which the app describes, and
          // not for a temp row, whose Customize is disabled until its create syncs.
          onAddMuscles={
            !exercise.isGlobal && !isTempExerciseId(exercise.id) && exercise.createdByYou !== false
              ? () => {
                  setShowAboutSheet(false);
                  setShowConfigureModal(true);
                }
              : null
          }
        />
      )}

      {showConfigureModal && (
        <ConfigureExerciseModal
          exercise={exercise}
          personId={personId}
          exerciseId={exercise.id}
          allTags={tags}
          appliedTagNames={(exercise.tags || []).map((t) => t.name)}
          customFields={customFields}
          onClose={() => setShowConfigureModal(false)}
          onFieldsChanged={refetchCustomFields}
          onTagsChanged={onPersonalizationChanged || (() => {})}
          onExerciseChanged={onPersonalizationChanged || (() => {})}
          onRequestDelete={handleRequestDelete}
          muscles={muscles}
          // The server's row, written into the cached catalog in place (muscles live there), so the
          // strip and sheet show the change at once. Patches an existing entry only -- never builds
          // the catalog from one row (offline-internals.md).
          onMusclesSaved={patchCatalogRow}
          loadType={loadType}
          onLoadTypeSaved={patchCatalogRow}
          distance={
            distanceStyle && {
              unit: distanceUnit === METERS ? null : distanceUnit,
              onUnitChange: changeDistanceUnit,
              addedWeight: showWeightStepper,
              onAddedWeightChange: changeAddedWeight,
            }
          }
        />
      )}

      {editingSet && (
        <EditSetModal
          set={editingSet}
          personId={personId}
          exerciseId={exercise.id}
          exerciseName={exercise.name}
          sessionId={contextSessionId}
          loadType={loadType}
          distanceStyle={distanceStyle}
          distanceUnit={distanceUnit}
          onClose={() => setEditingSet(null)}
          onSaved={() => {
            setEditingSet(null);
            // Re-arm the volume-celebration latch: an edit can lower this exercise's all-time
            // session-volume record, and a latch left at the old value would suppress every
            // genuine new record below it, permanently. See PERSON_DEFAULTS.volumePrCelebrated.
            clearVolumePrCelebrated(exercise.id);
          }}
        />
      )}

      {showSessionNoteModal && (
        <ExerciseNoteModal
          title="Note for this workout"
          subtitle={
            editingSessionId
              ? `Just for ${exercise.name}, in this workout. It shows in History.`
              : `Just for ${exercise.name} today. It shows again next time, in your Last time card.`
          }
          initialNote={sessionNote || ''}
          onClose={() => setShowSessionNoteModal(false)}
          onSave={handleSaveSessionNote}
        />
      )}

      {/* The sheet holds its own draft and only calls this on Done -- Cancel, the X and Escape
          all discard. What it does call is changeSecond, the same handler the +/- buttons use, so
          a picked value lands in the draft stamped source:'user' exactly as a typed one did: no
          second path into the draft, and no way for a background re-seed to stomp it. */}
      {showDurationPicker && (
        <DurationPickerSheet
          // shownDuration, not durationValue: a field already blank should open the wheel at 0:00
          // rather than at the 30s default, which would silently pre-answer the question.
          valueSeconds={shownDuration ?? 0}
          onChange={changeSecond}
          hours={!!distanceStyle}
          onClose={() => setShowDurationPicker(false)}
        />
      )}
    </div>
  );
}

// --color-accent-text, not --color-accent, on every one of these: they are all small
// text, where the brand orange is 3.44:1 and fails AA. See the accent token comments
// in index.css.
const cardLabelStyle = {
  fontSize: 'var(--text-2xs)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--color-muted)',
  textTransform: 'uppercase',
  letterSpacing: 'var(--tracking-label)',
  marginBottom: 'var(--space-1)',
};

// A set's distance as its two fields, or neither: absent, never null, so a set without one is written
// exactly as it was before there were distances.
function distanceOf({ distance, distanceUnit }) {
  return distance > 0 ? { distance, distanceUnit } : {};
}

// " · 4,200 lb" after the card's date, or nothing when the workout's volume isn't known: its sets were
// saved without a weight or reps, and "Today · 0 lb" read as a result.
function captionVolume(sets, kind, unit) {
  const shownKind = captionVolumeKind(sets, kind);
  const volume = sessionVolume(sets, shownKind);
  return volume > 0 ? ` · ${formatVolume(volume, shownKind, unit)}` : '';
}

const isTargetNow = (target, { weight, reps, repsMax, unit }) =>
  target != null && !target.differ && sameTarget(target.sets[0], { targetWeight: weight, targetReps: reps, targetRepsMax: repsMax, targetUnit: unit });

// The summary card's first page in a self-paced routine: what to aim for, and which set comes next. One
// line where every set is the same, a pill each where they differ, with the next set's picked out.
//
// `offer` is a suggested weight not yet taken ({ hit, label, onTake }) or one just taken ({ gain, onUndo }).
// Its button has one place for both, so taking it moves nothing.
// Room kept in the empty record for what the first set writes there, so nothing under it moves: words nobody
// sees or hears.
function Reserved({ className, children }) {
  return <span className={['reserved', className].filter(Boolean).join(' ')} aria-hidden="true">{children}</span>;
}

// "EST. 1RM" and under it "DEC 21, 2026". ⚠️ Never on one line with a "·" between them: with a year in it the date
// dropped below on most phones and left the dot behind, and on the small ones Log set moved down as the numbers
// loaded, under the thumb (2.7's end user test, LOOK-F2 and AUTO-1). A card with no date keeps its line's room, below
// the value, so it is as tall with one as without (CardDateRoom).
function CardLabel({ name, date = null, children = null }) {
  return (
    <div className="summary-card-label" style={cardLabelStyle}>
      <div>
        {name}
        {children}
      </div>
      {date && <div>{date}</div>}
    </div>
  );
}

function CardDateRoom() {
  return (
    <div className="summary-card-date-room" style={{ ...cardLabelStyle, marginBottom: 0 }}>
      <Reserved>Today</Reserved>
    </div>
  );
}

function TargetPage({ target, unit, logged, offer = null, paged = false }) {
  const { count, differ } = target;
  const sets = target.sets.map((set) => targetIn(set, unit)); // as the box under it
  const done = count != null && logged >= count;
  // Pills that share a unit say it once, beside the label: with it in every pill, three sets stack one
  // to a line on a phone and push Log set under the bottom bar.
  const units = new Set(sets.filter((set) => Number(set.targetWeight) > 0).map((set) => set.targetUnit || 'lb'));
  const sharedUnit = differ && units.size === 1 ? [...units][0] : null;
  const allDone = count === 1 ? 'Set done' : count === 2 ? 'Both sets done' : `All ${count} sets done`;
  return (
    <>
      <div style={{ ...cardLabelStyle, paddingRight: paged ? 'var(--space-8)' : undefined }}>
        Target{sharedUnit && ` · ${sharedUnit}`}
      </div>
      {differ ? (
        <div className="set-pill-row" style={{ marginTop: 2 }}>
          {sets.map((set, i) => (
            <span key={i} className={`set-pill${i === logged ? ' set-pill--next' : ''}`}>
              {formatTarget(set, { tight: true, unitless: sharedUnit != null }) ?? '–'}
            </span>
          ))}
        </div>
      ) : (
        <div className="summary-card-value" style={{ fontWeight: 'var(--weight-bold)' }}>
          {formatTarget(sets[0]) ?? setsLabel(count)}
          {offer?.gain && <span className="target-gain">{offer.gain}</span>}
        </div>
      )}
      {(count != null || offer?.hit) && (
        <div className="summary-card-caption summary-card-caption--sets">
          {done && <IconCheck size={14} />}
          {offer?.hit ? `You hit ${offer.hit.sets} × ${offer.hit.reps} last time` : done ? allDone : `Set ${logged + 1} of ${count}`}
        </div>
      )}
      {offer?.onTake && (
        <button type="button" className="target-offer pressable" onClick={offer.onTake}>
          <IconArrowUp size={14} />
          {offer.label}
        </button>
      )}
      {offer?.onUndo && (
        <button type="button" className="target-offer target-offer--undo pressable" onClick={offer.onUndo}>
          Undo
        </button>
      )}
    </>
  );
}

// A standing per-person note (persists across every session for this exercise) -- neutral
// border so it reads as "always true", distinct from the session note's accent border
// below ("true today").
const pinnedNoteStyle = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 'var(--space-2)',
  width: '100%',
  boxSizing: 'border-box',
  textAlign: 'left',
  background: 'var(--color-subtle-bg)',
  border: 'none',
  borderLeft: '3px solid var(--color-border)',
  borderRadius: 'var(--radius-sm)',
  padding: 'var(--space-3) var(--space-4)',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-muted)',
  cursor: 'pointer',
  marginBottom: 'var(--space-2)',
  // A note is free text: one long unbroken word wraps inside the box instead of widening the page.
  overflowWrap: 'anywhere',
  minWidth: 0,
};

// A note scoped to the current session -- accent border distinguishes it from the
// standing note above.
const sessionNoteStyle = {
  ...pinnedNoteStyle,
  borderLeft: '3px solid var(--color-accent)',
  color: 'var(--color-text)',
  whiteSpace: 'pre-line',
};

const stepNoteStyle = { ...pinnedNoteStyle, margin: '0 0 var(--space-2)', cursor: 'default', whiteSpace: 'pre-line' };

function setupPillStyle(value) {
  return {
    flexShrink: 0,
    minHeight: 32,
    padding: 'var(--space-1) var(--space-3)',
    borderRadius: 'var(--radius-full)',
    border: `1px solid ${value ? 'var(--color-border)' : 'var(--color-highlight-border)'}`,
    background: value ? 'var(--color-bg)' : 'var(--color-highlight-bg)',
    color: value ? 'var(--color-text)' : 'var(--color-highlight-text)',
    fontSize: 'var(--text-xs)',
    fontWeight: 'var(--weight-semibold)',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    // A long value is cut with an ellipsis inside the screen, never past its edge (Duet,
    // 2026-12-18: one unbroken word pushed the page 155px wide). Tapping opens the whole value.
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };
}

// displaySets' order: the queued rows merged into the synced ones by when each was logged. A
// queued row carries its `clientLoggedAt`, a synced row its `createdAt` -- which the server takes
// from that same `clientLoggedAt` for a live set (WorkoutSetService), so both sides read one
// clock. onMutate's optimistic row has its waiting save's time (`timed` above): after a reload some waiting sets are
// in the list and some aren't, and the newest stood second (SAV-F6). One with no time at all is never taken ahead of a
// queued one.
// Both inputs are already in order: pending sorted by clientLoggedAt, sessionSets as served.
function mergeSetsByTime(pending, synced) {
  if (pending.length === 0) return synced;
  const timeOf = (value) => {
    const ms = value ? Date.parse(value) : NaN;
    return Number.isNaN(ms) ? null : ms;
  };
  const merged = [];
  let p = 0;
  for (const row of synced) {
    const rowAt = timeOf(row.createdAt ?? row.clientLoggedAt);
    while (p < pending.length && (rowAt === null || (timeOf(pending[p].clientLoggedAt) ?? -Infinity) < rowAt)) {
      merged.push(pending[p++]);
    }
    merged.push(row);
  }
  return merged.concat(pending.slice(p));
}
