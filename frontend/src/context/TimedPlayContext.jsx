import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { nextWorkoutAs, startedFrom } from '../lib/programEntries';
import { dispatchDurableWrite, START_WORKOUT_MUTATION_KEY } from '../lib/queryClient';
import { isSessionEnded } from '../lib/endedSessions';
import { useAuth } from './AuthContext';
import { useAppState } from './AppStateContext';
import { loadTimedRun, saveTimedRun } from '../lib/timedPlayPersistence';
import { onInterrupted, playCue, primeCues } from '../lib/cues';
import { tryHaptic } from '../lib/haptics';
import {
  cancelStepAlerts,
  ensureRestNotificationPermission,
  isSpeaking,
  prepareSpeech,
  primeSpeech,
  scheduleStepAlerts,
  speak,
  stopSpeaking,
  syncPushRegistration,
} from '../lib/native';
import { speaksSteps, useSpeaksSteps } from '../lib/spokenSteps';
import { newId } from '../utils/id';
import {
  PLAYING,
  REVIEW,
  SEGMENT,
  addPerson as addPersonTo,
  addTime as addTimeTo,
  back as backIn,
  catchUp,
  createRun,
  currentPeople,
  cueBetween,
  checkAll as checkAllIn,
  done as doneIn,
  toggleCheck as toggleCheckIn,
  end as endIn,
  endIfIdle,
  pause as pauseIn,
  removePerson as removePersonFrom,
  swap as swapIn,
  withPersonSteps,
  resume as resumeIn,
  skip as skipIn,
  stepAlertsFrom,
  viewOf,
  warningBetween,
} from '../utils/timedPlay';
import { PLAY_PATH, isPlayPath } from '../components/timed/playRoutes';
import { buildPlaySteps, routinesDoing } from '../components/timed/playSteps';
import { programWorkoutOf } from '../utils/programPlan';
import { SPOKEN_FINISH, spokenAhead, spokenLine, spokenWarning } from '../components/timed/playText';
import { roundsOf } from '../utils/timedSteps';
import { isOlder, isTheirsAlone, watchSteps, withWatchState } from '../utils/watchTimed';
import { deviceTimeZone } from '../utils/datetime';
import { closeRun, publishRun, watchRun } from '../lib/groupRunSync';
import {
  applySnapshot,
  followerRunFrom,
  followerStartedAt,
  goOwnWay,
  groupKeyOf,
  FOLLOW_STATES,
  isFollowing,
  isStarterRun,
  leaveGroup,
  markAway,
  parseSnapshot,
  rejoinGroup,
  snapshotOf,
  snapshotPerson,
} from '../utils/groupRun';

// How far this phone's measured clock offset may wander before the starter sends its run again in the
// new one (see the publish effect). Each round trip measures it within about half its length anyway.
const OFFSET_SLACK_MS = 250;

// The starter's run as it would be sent, in its own clock: what "has it changed?" compares.
const publishKeyOf = (run) => JSON.stringify(snapshotOf(run, 0));

// What the starter's phone sends the group: its run, in server time.
const publishBodyOf = (run, { version, offset }) => ({
  personId: run.people[0].personId,
  routineId: run.routineId,
  routineName: run.routineName,
  version,
  status: run.status,
  state: JSON.stringify(snapshotOf(run, offset)),
  // Everyone picked at this Start, until the server has heard it once (it invites each person at most
  // once). Only a run started on this build has `group` with invited false.
  invite: run.group && run.group.invited === false ? run.people.map((p) => p.personId) : [],
});

// The timed routine player's ONE run on this device (phase 4): what is playing, kept through a
// reload, an app iOS killed, and a phone locked for the whole routine. utils/timedPlay.js is its
// rules (pure, wall-clock); this provider holds the run, persists it on every change
// (lib/timedPlayPersistence.js, synchronous), and does what the run needs from the device:
//
//   - moves the run on as Countdowns and rests run out, and ends one left idle ("Forgot to end it")
//   - plays the cues: 3-2-1 beeps, a beep and a haptic at each change, a halfway beep
//   - asks the device to say each step change while Huddle is in the background (the App Store app;
//     a no-op on the web), cancelled when it comes back, the way "Rest's up" is
//   - pauses itself when a phone call or Siri takes the audio while the player is on screen
//
// One code path in every connectivity mode: nothing here touches the network. Starting records each
// person's run in their app-state slice the way any routine start does (the device names it), and the
// player's results live only on the device until the review saves them (phase 5).
//
// The clock that DRAWS the player (a quarter-second tick) is not in this context's value: only the
// player and the playing bar re-render that often (`usePlayClock`), never the Log screen beneath.

const TimedPlayContext = createContext(null);

const TICK_MS = 250;

// The words come after the "go" beep, not over it.
const AFTER_BEEP_MS = 400;
// A run seen getting ready this soon has only just been started.
const JUST_STARTED_MS = 1500;

// What to say at this tick (playText.js), or null.
function wordsAt(run, before, view, gapMs, cue) {
  if (run.status === REVIEW) return before && run.finished ? SPOKEN_FINISH : null;
  if (cue === 'go') return spokenLine(before, view);
  if (!before) return view.kind === SEGMENT.READY && view.elapsedMs < JUST_STARTED_MS && !view.paused ? spokenLine(null, view) : null;
  return warningBetween(run, before, view, gapMs) ? spokenWarning(view) : null;
}

const sayAlert = (before, after) => (after ? spokenLine(before, after) : SPOKEN_FINISH);

export function TimedPlayProvider({ children }) {
  const { status, account, user } = useAuth();
  const { startRoutine, startRoutineTogether, stampRoutineRunEnded, handOffRoutineRun } = useAppState();
  const navigate = useNavigate();
  const accountId = account?.id ?? null;
  const defaultUnit = account?.defaultUnit;
  const userId = user?.id ?? null;
  const scopeKey = accountId == null ? null : `${accountId}:${userId ?? ''}`;

  const [state, setState] = useState({ scopeKey: undefined, run: null });
  const run = state.scopeKey === scopeKey ? state.run : null;
  const runRef = useRef(run);
  runRef.current = run;

  // Load this login's run once its identity is known; a login change loads that login's.
  useEffect(() => {
    if (status !== 'authenticated') return;
    setState({ scopeKey, run: loadTimedRun(accountId, userId) });
  }, [status, accountId, userId, scopeKey]);

  // Every change, written before anything else can happen.
  const update = useCallback(
    (fn) => {
      setState((current) => {
        if (current.scopeKey !== scopeKey) return current;
        const next = fn(current.run);
        if (next === current.run) return current;
        saveTimedRun(accountId, userId, next);
        return { scopeKey, run: next };
      });
    },
    [accountId, userId, scopeKey],
  );

  // When a run goes over to its review, each person's run is stamped with that moment, so the run's
  // end reaches the server as when it actually ended, however much later it is saved (AppStateContext's
  // run-ending watcher sends it).
  const stampedRef = useRef(null);
  useEffect(() => {
    if (!run || run.status !== REVIEW || run.endedAt == null) return;
    if (stampedRef.current === run.key) return;
    stampedRef.current = run.key;
    const endedAt = new Date(run.endedAt).toISOString();
    for (const p of run.people) stampRoutineRunEnded(p.personId, p.runKey, endedAt);
  }, [run, stampRoutineRunEnded]);
  // Back from its review by a tap on the Watch: that moment was not its end. A page that wakes on a locked iPhone
  // runs its own clock before it reads the Watch, so a pause there longer than the routine had left looks
  // finished until it does (watchSim). Only that way back: nothing here changes without a Watch.
  const revivedRef = useRef(null);
  useEffect(() => {
    if (run?.status !== PLAYING || revivedRef.current !== run.key) return;
    revivedRef.current = null;
    stampedRef.current = null;
    for (const p of run.people) stampRoutineRunEnded(p.personId, p.runKey, null);
  }, [run, stampRoutineRunEnded]);

  // The heartbeat: moves the run on, ends an idle one, and plays the cues. Only while something plays.
  const playing = run?.status === PLAYING;
  const lastTickRef = useRef({ at: 0, view: null });
  useEffect(() => {
    if (!playing) {
      lastTickRef.current = { at: 0, view: null };
      return undefined;
    }
    const tick = () => {
      const now = Date.now();
      const current = runRef.current;
      if (!current) return;
      const moveOn = (r) => (r ? endIfIdle(catchUp(r, now), now) : r);
      const next = moveOn(current);
      // From the run as it is by then, never `next` itself: a tap on the Watch can have come in since this render.
      if (next !== current) update(moveOn);
      const view = viewOf(next, now);
      const last = lastTickRef.current;
      const gap = last.at ? now - last.at : Infinity;
      const cue = cueBetween(last.view, view, gap);
      lastTickRef.current = { at: now, view };
      if (document.visibilityState !== 'visible') return;
      if (cue) playCue(cue);
      if (cue === 'go') tryHaptic('cue');
      const words = speaksSteps() ? wordsAt(next, last.view, view, gap, cue) : null;
      if (words) speak(words, { delayMs: cue === 'go' ? AFTER_BEEP_MS : 0 });
    };
    tick();
    const id = setInterval(tick, TICK_MS);
    return () => clearInterval(id);
  }, [playing, update]);

  // "Voice cues" (lib/spokenSteps.js). The App Store app needs its words made before the phone is
  // locked, so all of them are asked for at the start. Pausing hushes it mid-word.
  const speaks = useSpeaksSteps();
  const paused = run?.pausedAt != null;
  useEffect(() => {
    if (speaks && playing) prepareSpeech(spokenAhead({ ...runRef.current, seg: 0 }));
  }, [speaks, playing, run?.key, run?.swaps]);
  // Two effects on purpose: turning it on while paused must leave the switch's own sample to be heard.
  useEffect(() => {
    if (paused) stopSpeaking();
  }, [paused]);
  useEffect(() => {
    if (!speaks) stopSpeaking();
  }, [speaks]);

  // Step alerts while Huddle is in the background; cancelled when it is looked at again. Scheduled from
  // the run as it is at that moment, so a pause, skip or +30s before leaving is already in them.
  // Not a connectivity branch: local notifications need no network (useRestNotifications).
  useEffect(() => {
    const onVisibility = () => {
      const current = runRef.current;
      if (document.visibilityState === 'hidden') {
        stopSpeaking(); // From here on the alerts say it.
        if (current?.status !== PLAYING) return;
        const names = Object.fromEntries(current.steps.map((s) => [s.exerciseId, s.exerciseName]));
        // Whatever the Watch is doing, for the reason in useRestNotifications. Pausing or skipping there takes
        // these back (WatchLink.swift#removeAlerts), which only someone training alone can do.
        const playing = currentPeople(current);
        scheduleStepAlerts(
          stepAlertsFrom(current, Date.now(), (id) => names[id] ?? null, speaksSteps() ? sayAlert : undefined),
          playing.length === 1 ? playing[0] : null,
        );
      } else {
        cancelStepAlerts();
        lastTickRef.current = { at: 0, view: null };
        if (current?.status === PLAYING) primeCues();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // A phone call or Siri while the player is on screen pauses it (the plan's "Phone call or Siri").
  // Locking the phone keeps the clock running: lib/cues.js tells the two apart.
  useEffect(
    () =>
      onInterrupted(() => {
        // Safari can take the sound from the page for the page's own voice, which is no phone call.
        if (document.visibilityState !== 'visible' || isSpeaking()) return;
        update((current) => (current?.status === PLAYING ? pauseIn(current, Date.now()) : current));
      }),
    [update],
  );

  // Minimized is the DEVICE's, not a person's (Nate, Dec 7): one run, one screen, so leaving the
  // player minimizes it for everyone on this device doing the routine, and opening it opens it for
  // them all. AppShell's person switch reads it, so switching to someone else in the run keeps the
  // player as it was rather than reopening it from that person's last tab. Kept on the run (and so
  // persisted with it): a reload while minimized stays minimized. Set on a CHANGE of screen only, so a
  // reload or the run's first load never decides it.
  const location = useLocation();
  const onPlayer = isPlayPath(location.pathname);
  const wasOnPlayerRef = useRef(onPlayer);
  useEffect(() => {
    if (wasOnPlayerRef.current === onPlayer) return;
    wasOnPlayerRef.current = onPlayer;
    update((current) => (current && !!current.minimized === onPlayer ? { ...current, minimized: !onPlayer } : current));
  }, [onPlayer, update]);

  // A run that is over has nothing to say in the background.
  useEffect(() => {
    if (run?.status !== PLAYING) cancelStepAlerts();
  }, [run?.status]);

  // A phone FOLLOWING someone else's run has one control, Leave (phase 6, Nate Dec 14): the run is
  // the starter's, so every other action here does nothing until it goes its own way.
  const act = useCallback(
    (fn) => {
      primeCues();
      if (speaksSteps()) primeSpeech();
      update((current) => (current && !isFollowing(current) ? fn(current, Date.now()) : current));
    },
    [update],
  );

  // ---- Following a family routine on your own phone (phase 6) ----
  //
  // The group as last heard (not persisted: it is only ever as fresh as the last answer): the server's
  // view, this device's clock offset from it, and when it was heard. lib/groupRunSync.js carries it;
  // utils/groupRun.js is the rules. One code path in every connectivity mode: with nothing getting
  // through, each phone's run carries on by its own clock (wall-clock, timedPlay.js), the starter's
  // phone keeps the people it last heard about, and a following phone offers "Continue on your own"
  // once it has heard nothing from the starter for a minute (TimedPlayer). Register:
  // resilience.md, "Following a family routine".
  const [groupState, setGroupState] = useState({ key: null, view: null, heardAt: null });
  const offsetRef = useRef(0);
  const versionRef = useRef(0);
  // The starter's phone: what it last sent (the run in its own clock, `publishKeyOf`) and how to send
  // again at once (groupRunSync's `stop.now`), so a tap reaches the others without waiting for the
  // heartbeat (Duet, Dec 17).
  const sentKeyRef = useRef(null);
  const sendNowRef = useRef(null);
  const groupKey = groupKeyOf(run);
  const role = !groupKey ? null : isStarterRun(run) ? 'starter' : 'follower';
  // What this phone says to the group, if anything: the starter publishes until its review has been
  // published; a follower checks in while it plays (following or on its own), and once after Leave.
  let syncMode = null;
  if (role === 'starter' && !run.group?.closed) syncMode = 'publish';
  // A phone gone its own way that ends its run has left too, as far as the starter's phone can tell.
  else if (role === 'follower' && (run.group.left || (run.group.own && run.status === REVIEW)) && !run.group.leftSent) {
    syncMode = 'left';
  }
  else if (role === 'follower' && run.status === PLAYING && !run.group.left) syncMode = run.group.own ? 'own' : 'following';

  useEffect(() => {
    if (!syncMode || !groupKey) return undefined;
    const heard = (view, offset) => {
      offsetRef.current = offset;
      setGroupState({ key: groupKey, view, heardAt: Date.now() });
    };
    if (syncMode === 'publish') {
      // A new version only when the run changed (or this phone's clock offset moved by more than
      // OFFSET_SLACK_MS), so a phone that holds the newest is spared it (groupRunSync's `have`). The
      // run is sent in the offset of the version, not the latest measurement: each round trip
      // measures it a few ms differently, which would otherwise be a "change" every heartbeat.
      let sent = null;
      sentKeyRef.current = null;
      const stop = publishRun(
        groupKey,
        () => {
          const current = runRef.current;
          if (!current || groupKeyOf(current) !== groupKey) return null;
          const key = publishKeyOf(current);
          const offset = offsetRef.current;
          if (!sent || sent.key !== key || Math.abs(offset - sent.offset) > OFFSET_SLACK_MS) {
            versionRef.current = Math.max(versionRef.current + 1, Date.now());
            sent = { key, offset, version: versionRef.current };
          }
          sentKeyRef.current = key;
          return publishBodyOf(current, sent);
        },
        (view, offset) => {
          heard(view, offset);
          const current = runRef.current;
          if (!current || groupKeyOf(current) !== groupKey) return;
          // Someone following (or who followed) on their own phone leaves this phone's run: their phone
          // owns their run now, so their routine leaves this device with no END (handOffRoutineRun).
          const onOwnPhones = (view?.members ?? [])
            .filter((m) => FOLLOW_STATES.includes(m.followState))
            .map((m) => m.personId);
          for (const p of current.people) {
            if (!p.away && onOwnPhones.some((id) => String(id) === String(p.personId))) {
              handOffRoutineRun(p.personId, p.runKey);
            }
          }
          const closed = current.status === REVIEW && view?.status === 'review';
          update((r) => {
            if (!r || groupKeyOf(r) !== groupKey) return r;
            const marked = markAway(r, onOwnPhones);
            if (marked.group?.invited && !!marked.group.closed === closed && marked === r) return r;
            return { ...marked, group: { ...(marked.group ?? {}), key: groupKey, role: 'starter', invited: true, closed } };
          });
        },
      );
      sendNowRef.current = stop.now;
      return () => {
        sendNowRef.current = null;
        stop();
      };
    }
    return watchRun(
      groupKey,
      () => {
        const current = runRef.current;
        if (!current || groupKeyOf(current) !== groupKey || !current.group) return null;
        // Leaving after running it to the end alone says so (V151), beside 'left' rather than as a
        // fourth state, so an older server stores a plain leave and an older starter reads one.
        const finished = syncMode === 'left' && !!current.group.own && !!current.finished;
        return { personId: current.group.personId, seg: current.seg, state: syncMode, ...(finished ? { finished: true } : {}) };
      },
      (view, offset) => {
        heard(view, offset);
        if (syncMode === 'left') {
          update((r) => (r?.group && groupKeyOf(r) === groupKey ? { ...r, group: { ...r.group, leftSent: true } } : r));
          return;
        }
        if (syncMode !== 'following') return;
        const snapshot = parseSnapshot(view?.state);
        update((r) => {
          if (!r || groupKeyOf(r) !== groupKey) return r;
          const named = view?.starterName && r.group.starterName !== view.starterName
            ? { ...r, group: { ...r.group, starterName: view.starterName } }
            : r;
          return applySnapshot(named, snapshot, offset, Date.now());
        });
      },
    );
  }, [syncMode, groupKey, update, handOffRoutineRun]);

  // The starter's run changed from what it last sent (a tap, a Countdown running out, someone going
  // to their own phone): send it now. The run object only changes when the run does (catchUp returns
  // the same one), so this is not every frame.
  useEffect(() => {
    if (syncMode !== 'publish' || !run || sentKeyRef.current == null) return;
    if (publishKeyOf(run) !== sentKeyRef.current) sendNowRef.current?.();
  }, [run, syncMode]);

  // Forgets the run, after its review is saved or discarded. A starter's group that has not heard the
  // review yet is told first (closeRun), or it would go on offering the routine to everyone else. Not
  // after it was discarded offline and the app closed; the server's own limit covers that.
  const closingRef = useRef(new Set());
  // `ended`: finished on the Apple Watch, so this run may still be playing here.
  const clear = useCallback(({ ended = false } = {}) => {
    const current = ended && runRef.current ? endIn(runRef.current, Date.now()) : runRef.current;
    const key = groupKeyOf(current);
    if (key && isStarterRun(current) && !current.group?.closed && current.status === REVIEW) {
      versionRef.current = Math.max(versionRef.current + 1, Date.now());
      const body = publishBodyOf(current, { version: versionRef.current, offset: offsetRef.current });
      closingRef.current.add(closeRun(key, body));
    }
    update(() => null);
  }, [update]);
  // This login's, so they stop with it.
  useEffect(() => {
    const closing = closingRef.current;
    return () => {
      for (const stop of closing) stop();
      closing.clear();
    };
  }, [scopeKey]);

  const openPlayer = useCallback(() => navigate(PLAY_PATH), [navigate]);
  const queryClient = useQueryClient();

  // The run's workout, as the server's answer names it. The review asks whether that workout is still
  // the one in progress, and nothing else on the device can say: a following phone's start time is
  // the starter's, converted by a measured clock offset, so comparing times called a workout "newer"
  // when the two phones' clocks were a second or two apart, and the end question never came (Dec 2026).
  const startWorkoutFor = useCallback(
    (variables) => {
      const sent = dispatchDurableWrite(queryClient, START_WORKOUT_MUTATION_KEY, variables);
      Promise.resolve(sent).then((session) => {
        if (session?.id == null) return;
        const { key } = variables.routineRun;
        // This phone can still show a workout they have since ended on their own: the one the server opened for this
        // routine is this routine's, so Discard closes it.
        const opened = Date.parse(session.startedAt) >= Date.parse(variables.startedAt) - 1000;
        update((run) =>
          run?.people.some((p) => p.runKey === key && p.sessionId !== session.id)
            ? { ...run, people: run.people.map((p) => (p.runKey === key ? { ...p, sessionId: session.id, freshWorkout: p.freshWorkout || opened } : p)) }
            : run,
        );
      });
    },
    [queryClient, update],
  );

  // Starting a timed routine starts the workout, for everyone in it (phase 5, Nate Dec 7): one queued START_WORKOUT
  // each, which opens or joins their live workout and ties their run to it, so the review's sets are saved there
  // however late. A placeholder live session lights the session bar at once, exactly as a workout's first set does
  // (ExerciseDetail's onMutate), and fetchLiveSession keeps it while the start is queued. One code path in every mode.
  const openWorkoutFor = useCallback(
    (person, { routineId, routineName }) => {
      const { personId, runKey, groupKey, startedAt, timeZone } = person;
      queryClient.setQueryData(
        queryKeys.liveSession(personId),
        (prev) => (prev && !isSessionEnded(personId, prev.id) ? prev : { id: null, startedAt }),
      );
      startWorkoutFor({
        personId,
        tempId: `start-${runKey}`,
        startedAt,
        timeZone,
        routineRun: { key: runKey, routineId, routineName, startedAt, groupKey, ...programWorkoutOf(person) },
      });
    },
    [queryClient, startWorkoutFor],
  );

  // Starts the player for a timed routine: everyone in `people` ([{ personId, freshWorkout }]), each
  // with their own run in their app-state slice (named here, on the device, as every routine start is)
  // and one group key when there is more than one. `steps` is buildPlaySteps' snapshot.
  const start = useCallback(
    ({ routine, steps, people, activePersonId }) => {
      primeCues();
      if (speaksSteps()) primeSpeech();
      ensureRestNotificationPermission();
      const now = Date.now();
      const startedAt = new Date(now).toISOString();
      const timeZone = deviceTimeZone();
      const together = people.length > 1;
      // A family routine always has a group (phase 6), so someone can join it on their own phone even
      // when it was started for one person.
      const groupKey = together || routine.family === true ? newId() : null;
      // The next invitation to follow along reaches this login as a push once iOS says yes; this is
      // the first moment the question is about something (lib/native/push.js). A no-op on the web.
      if (groupKey) syncPushRegistration({ ask: true });
      const withKeys = people.map((p) => ({ ...p, runKey: newId(), groupKey, startedAt, timeZone }));
      if (together) {
        startRoutineTogether(routine.id, {
          routineName: routine.name,
          groupKey,
          people: withKeys.map((p) => ({ personId: p.personId, freshWorkout: p.freshWorkout, key: p.runKey })),
          activePersonId,
          startedAt,
          // Anyone not holding the device opens on the player when switched to.
          firstPath: PLAY_PATH,
        });
      } else {
        startRoutine(routine.id, {
          routineName: routine.name,
          freshWorkout: withKeys[0].freshWorkout,
          key: withKeys[0].runKey,
          personId: withKeys[0].personId,
          startedAt,
          groupKey,
        });
      }
      for (const p of withKeys) openWorkoutFor(p, { routineId: routine.id, routineName: routine.name });
      update(() => {
        const created = createRun({
          key: groupKey ?? withKeys[0].runKey,
          routineId: routine.id,
          routineName: routine.name,
          steps,
          people: withKeys,
          now,
          rounds: roundsOf(routine),
          roundRest: { seconds: routine.roundRestSeconds ?? null, untilReady: routine.roundRestUntilReady === true },
        });
        // The starter's record, written at Start: what marks this run's picks as people to invite. A
        // family run restored from a build before phase 6 has none, so it is published (anyone can
        // Join) but invites nobody, since nobody starting it chose to notify anyone.
        return groupKey ? { ...created, group: { key: groupKey, role: 'starter', invited: false } } : created;
      });
      navigate(PLAY_PATH);
    },
    [navigate, openWorkoutFor, startRoutine, startRoutineTogether, update],
  );

  // The Apple Watch moved this run on while this page was frozen, or started one (components/watch/
  // WatchSync.jsx). Taken as it is there: both run on the same wall clock. Never over another run on this
  // device, and `isNew` only for one this device hasn't seen, so a late answer can't bring back a saved one.
  const takeFromWatch = useCallback(
    ({ personId, run: { key, routineId, routineName, startedAt, groupKey, program }, state, timeZone, isNew }) =>
      update((current) => {
        if (current) {
          if (!isTheirsAlone(current, personId, key) || isFollowing(current) || isOlder(state, current)) return current;
          const next = withWatchState(current, personId, state);
          if (current.status === REVIEW && next.status === PLAYING) revivedRef.current = current.key;
          return next;
        }
        const routine = isNew && (queryClient.getQueryData(queryKeys.routines(personId)) ?? []).find((r) => String(r.id) === String(routineId));
        if (!routine) return current;
        const created = createRun({
          key,
          routineId,
          routineName: routineName ?? routine.name,
          steps: watchSteps(routine, personId, undefined, defaultUnit),
          people: [{ personId, runKey: key, groupKey: groupKey ?? null, startedAt, timeZone, freshWorkout: false, ...(program ? { program } : {}) }],
          now: state.startedAt,
          rounds: roundsOf(routine),
          roundRest: { seconds: routine.roundRestSeconds ?? null, untilReady: routine.roundRestUntilReady === true },
        });
        return withWatchState({ ...created, minimized: true }, personId, state);
      }),
    [queryClient, update, defaultUnit],
  );

  // Joins a family routine running on someone else's phone (an invitation's link, or Join on the
  // routine), as `personId`, from the group the caller just read (`view`, with this device's clock
  // `offset`). The person keeps the run the starter named for them when they were picked; anyone else
  // gets a new one in the same group. Their workout starts as with any timed routine (a queued
  // START_WORKOUT). Answers 'joined', 'busy' (another run is on this device), or 'unreadable'.
  // The player REPLACES the follow link's entry: that page is the way in, and Back (Minimize) landing
  // on it joined again and reopened the player, so Minimize did nothing on a joined phone.
  const follow = useCallback(
    ({ view, personId, offset = 0 }) => {
      const snapshot = parseSnapshot(view?.state);
      if (!snapshot || !view?.groupKey) return 'unreadable';
      const key = view.groupKey;
      const existing = runRef.current;
      if (existing && groupKeyOf(existing) === key) {
        // Already this group's on this device: the starter's own run, or back after Leave.
        if (existing.group?.left && existing.status === REVIEW) update((r) => rejoinGroup(r));
        navigate(PLAY_PATH, { replace: true });
        return 'joined';
      }
      if (existing) return 'busy';
      primeCues();
      if (speaksSteps()) primeSpeech();
      ensureRestNotificationPermission();
      const now = Date.now();
      offsetRef.current = offset;
      const picked = snapshotPerson(snapshot, personId);
      const runKey = picked?.runKey ?? newId();
      const startedAt = new Date(followerStartedAt(snapshot, personId, offset, now)).toISOString();
      const timeZone = deviceTimeZone();
      const program = picked ? picked.program : nextWorkoutAs(queryClient, personId, snapshot.routineId, startedFrom(snapshot.people));
      // Joined without being picked: the starter's phone has none of their targets, as in useJoinRun (TMR-F9).
      const routinesOf = routinesDoing(() => program);
      const theirs = picked ? null : (routinesOf(personId) ?? []).find((r) => String(r.id) === String(snapshot.routineId));
      const live = queryClient.getQueryData(queryKeys.liveSession(personId));
      const freshWorkout = picked ? !!picked.freshWorkout : !(live && !isSessionEnded(personId, live.id));
      startRoutine(snapshot.routineId, {
        routineName: snapshot.routineName,
        freshWorkout,
        key: runKey,
        personId,
        startedAt,
        groupKey: key,
      });
      openWorkoutFor({ personId, runKey, groupKey: key, startedAt, timeZone, program }, snapshot); // History names it (Duet, 2027-01-01, R14)
      update(() =>
        followerRunFrom({
          snapshot,
          offsetMs: offset,
          groupKey: key,
          personId,
          runKey,
          freshWorkout,
          timeZone,
          starterName: view.starterName,
          program,
          ownSteps: theirs && buildPlaySteps(theirs, [personId], routinesOf, undefined, defaultUnit),
          now,
        }),
      );
      setGroupState({ key, view, heardAt: now });
      navigate(PLAY_PATH, { replace: true });
      return 'joined';
    },
    [navigate, openWorkoutFor, queryClient, startRoutine, update, defaultUnit],
  );

  const actions = useMemo(
    () => ({
      pause: () => act(pauseIn),
      resume: () => act(resumeIn),
      togglePause: () => act((r, now) => (r.pausedAt == null ? pauseIn(r, now) : resumeIn(r, now))),
      skip: () => act(skipIn),
      done: () => act(doneIn),
      toggleCheck: (personId) => act((r, now) => toggleCheckIn(r, personId, now)),
      checkAll: () => act(checkAllIn),
      back: () => act(backIn),
      addTime: () => act((r, now) => addTimeTo(r, now)),
      end: () => act(endIn),
      // `steps`: buildPlaySteps for someone new alone, with their targets and the exercises they do.
      // `opens`: the routine, for somebody in it for the first time, whose workout begins here as the others' did at
      // Start. Without it Done found none to end for them.
      addPerson: (person, steps = null, opens = null) => {
        if (opens) openWorkoutFor(person, opens);
        act((r, now) => addPersonTo(steps ? withPersonSteps(r, person.personId, steps) : r, person, now));
      },
      // Not `act`: on a phone following somebody else's run, what its own person does is still theirs.
      swap: (personId, index, instead) => update((r) => (r?.status === PLAYING ? swapIn(r, personId, index, instead, Date.now()) : r)),
      removePerson: (personId) => act((r, now) => removePersonFrom(r, personId, now)),
      setLocked: (locked) => update((r) => r && { ...r, locked }),
      // Replaces the run wholesale: the review's edits and saves (phase 5).
      replace: (fn) => update(fn),
      clear,
      // A following phone's one control: to its own review now (it can still come back before saving).
      leave: () => update((r) => (r && isFollowing(r) ? leaveGroup(endIn(r, Date.now())) : r)),
      // The starter's phone went quiet: this one runs the rest of the routine itself.
      continueOnOwn: () => update((r) => (r && isFollowing(r) ? goOwnWay(r) : r)),
    }),
    [act, clear, openWorkoutFor, update],
  );

  const value = useMemo(() => {
    // Someone following on their own phone is not in THIS device's run any more (phase 6).
    const ids = new Set((run?.people ?? []).filter((p) => !p.away).map((p) => String(p.personId)));
    return {
      run,
      // This login's run has been read from the device (a screen that needs a run waits for it).
      ready: scopeKey != null && state.scopeKey === scopeKey,
      isPlaying: run?.status === PLAYING,
      inReview: run?.status === REVIEW,
      // The player is minimized on this device (above).
      minimized: !!run?.minimized,
      // Whether a person is in this device's run (playing or waiting for review).
      includes: (personId) => personId != null && ids.has(String(personId)),
      start,
      follow,
      takeFromWatch,
      openPlayer,
      // The group as last heard: { view, heardAt } for this run's group, else nulls (phase 6).
      group: groupState.key != null && groupState.key === groupKey ? groupState : { key: null, view: null, heardAt: null },
      role,
      following: isFollowing(run),
      ...actions,
    };
  }, [run, scopeKey, state.scopeKey, start, follow, takeFromWatch, openPlayer, actions, groupState, groupKey, role]);

  return <TimedPlayContext.Provider value={value}>{children}</TimedPlayContext.Provider>;
}

// The run and its controls. Outside the provider (a test rendering one component, a screen outside
// the app shell) it reads as "nothing playing", so a caller never has to guard for it.
const NOTHING = {
  run: null,
  ready: true,
  isPlaying: false,
  inReview: false,
  minimized: false,
  includes: () => false,
  start: () => {},
  follow: () => 'unreadable',
  takeFromWatch: () => {},
  openPlayer: () => {},
  group: { key: null, view: null, heardAt: null },
  role: null,
  following: false,
  leave: () => {},
  continueOnOwn: () => {},
  pause: () => {},
  resume: () => {},
  togglePause: () => {},
  skip: () => {},
  done: () => {},
  toggleCheck: () => {},
  checkAll: () => {},
  back: () => {},
  addTime: () => {},
  end: () => {},
  addPerson: () => {},
  removePerson: () => {},
  swap: () => {},
  replace: () => {},
  clear: () => {},
};

export function useTimedPlay() {
  return useContext(TimedPlayContext) ?? NOTHING;
}

// The time, for drawing the player: re-renders its caller every quarter second while the run plays,
// and once a second otherwise (a paused clock still shows how long it has been paused for nothing,
// but the review's banner time and the bar stay right). The run itself moves on in the provider.
export function usePlayClock(active = true) {
  const { run } = useTimedPlay();
  const [now, setNow] = useState(() => Date.now());
  const fast = active && run?.status === PLAYING && run.pausedAt == null;
  useEffect(() => {
    if (!active || !run) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), fast ? TICK_MS : 1000);
    return () => clearInterval(id);
  }, [active, fast, run]);
  return now;
}
