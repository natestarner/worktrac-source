import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { hasDone, nextWorkoutAs, programNamed, programsVersionOf } from '../../lib/programEntries';
import { startedTheirOwn } from '../../lib/groupRunSync';
import { queryClient } from '../../lib/queryClient';
import { isRunUnderWay } from '../../lib/runUnderWay';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { followPath } from '../timed/playRoutes';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useRoutines } from '../../hooks/useRoutines';
import { queryKeys } from '../../api/queryKeys';
import { isSessionEnded } from '../../lib/endedSessions';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import { canShareWithFamily } from '../../utils/familyRoutines';
import { possessive } from '../../utils/routineUpdate';
import { routineAsDone, stepAsDone, writtenStep } from '../../utils/stepAlternatives';
import { isTimedRoutine, needsTime } from '../../utils/timedSteps';
import { useExerciseScreen } from '../log/useExerciseScreen';
import { LOG_PATH, exercisePath } from '../log/searchRoute';
import { asksWhoIsDoingIt } from './asksWho';
import WhoIsDoingThisSheet from './WhoIsDoingThisSheet';
import { useSomebodyElsesRun } from '../timed/playPeople';
import { buildPlaySteps, routinesDoing } from '../timed/playSteps';

// The ONE start for every routine (the plan's "One start"): the Routines tab's Start routine and the
// Log page's routine prompt both come through here. A routine starts for the person on screen, as it
// always has, unless it is a FAMILY routine this household has early access to and this login can log
// for two or more people: then "Who's doing this?" asks first (phase 2b), and Start starts it for
// everyone ticked.
//
// A TIMED routine with a Countdown step that has no time yet (the builder's amber "Set time") warns
// once first (phase 3): those steps run as Until done. Start anyway goes on to the start above; Cancel
// starts nothing. Nothing is saved either way.
//
// A TIMED routine, for a household with early access to them, opens the player (phase 4) instead of
// its first step, for the same people the same questions picked. While a timed routine is playing on
// this device nothing else starts: the question offers the player instead. While one waits for its
// review, another timed routine waits too (one review at a time); any other routine starts as usual.
//
// Nothing under way is ended by a tap alone (Nate, 2027-01-01): the routine they are partway through opens where they
// are, and any other asks first. Where "Who's doing this?" asks, it says under each name what starting ends.
//
// A listed routine whose program's own copy is their next workout starts that copy, as the program would.
//
// Starting writes nothing to the server either way -- the device names each run -- so this is one code
// path in every connectivity mode (parity-routine-start.spec.ts, parity-family-start.spec.ts).
//
// A routine that isn't saved yet (a ready-made one or somebody's link, SharedRoutinePage) starts through `startNew`:
// the same warnings and the same question first, so nothing is added for a start that can't happen, then `save`, the
// one part that needs a connection, then the same start.
//
// Returns `startRoutine(routine)`, `startNew(routine, save)`, `runUnderWay` and `whoSheet`, the sheet to render while it
// asks (null otherwise).
// `goToLogWhenEmpty`: a routine with no steps opens the Log page (the Routines tab), or stays put
// (the Log page itself).
// `joinable`: what somebody is doing now on their own phone (useJoinableGroups), by routine id. Start asks about joining
// them first: two starts of one workout save it twice (Duet, 2027-01-01, R10).
export function useRoutineStart({ goToLogWhenEmpty = false, joinable = null } = {}) {
  const navigate = useNavigate();
  const { openExercise } = useExerciseScreen();
  const {
    activePersonId,
    startRoutine: startForOne,
    startRoutineTogether,
    activeRoutinesByPerson,
    activeRoutineId,
    routineIndex,
    routineLoggedSteps,
    routineSwaps,
    routineRun,
    setRestTimer,
  } = useAppState();
  const { account, people } = useAuth();
  const { openConfirm, clearRestTimer } = useUI();
  const timedPlay = useTimedPlay();
  const somebodyElses = useSomebodyElsesRun(timedPlay.run);
  const { canWritePerson } = useAccountAccess();
  const { session: liveSession } = useLiveSession(activePersonId);
  // The routine "Who's doing this?" is asking about: { routine, from, instead }, or { routine, save } for one not saved yet.
  const [asking, setAsking] = useState(null);
  // The routine as the list holds it NOW, not as it was at the tap. Opened straight after a reload,
  // the list on screen is the copy restored from the device, and its refresh (refreshAfterRestore)
  // may still be on the way with last time's whole group in it (nightly, Dec 18: only the starter
  // was ticked). Falls back to the tapped copy for a routine the list no longer holds.
  const { everyRoutine: currentRoutines } = useRoutines(activePersonId);
  const askingNow = asking ? (currentRoutines.find((r) => String(r.id) === String(asking.routine.id)) ?? asking.routine) : null;

  // Whether a workout is already under way for this person when the routine starts
  // (AppStateContext#startRoutine's freshWorkout). The person on screen through useLiveSession, as
  // before; anyone else ticked from the same cache entry with the same ended-workout suppression.
  function hasLiveWorkout(personId) {
    if (String(personId) === String(activePersonId)) return !!liveSession;
    const session = queryClient.getQueryData(queryKeys.liveSession(personId));
    return !!session && !isSessionEnded(personId, session.id);
  }

  const pickable = (people ?? []).filter((p) => canWritePerson(p.id));

  function asksWho(routine) {
    return routine.family === true && asksWhoIsDoingIt(account) && pickable.length >= 2;
  }

  // One nobody has yet: ticking a second person is what puts it on everyone's list, so it asks where that can be done.
  const asksWhoFirst = asksWhoIsDoingIt(account) && canShareWithFamily(account, people) && pickable.length >= 2;

  function openFirstStep(routine) {
    const first = routine.exercises?.[0]?.exerciseId;
    if (first != null) openExercise(first);
    else if (goToLogWhenEmpty) navigate(LOG_PATH);
  }

  // Whether this routine runs in the player: timed, and the household has the early access.
  function plays(routine) {
    return isTimedRoutine(routine) && hasEarlyAccess(account, EARLY_ACCESS.TIMED_ROUTINES);
  }

  // The program workout it counts as for one person: the one tapped, for whoever tapped it, and anybody else's own
  // next one, or the one they missed.
  function programFor(routine, personId, from) {
    const started = from?.slot ?? nextWorkoutAs(queryClient, activePersonId, routine.id);
    const program = String(personId) === String(activePersonId) ? started : nextWorkoutAs(queryClient, personId, routine.id, started);
    return program ? { program } : {};
  }

  // The player takes over for everyone in it: each person's routine is started in their own slice (as
  // any start), and their rest timer stops, since the player is the one clock on screen.
  // `instead`: the run going on somebody else's phone that they were asked to join, and didn't.
  function play(routine, personIds, from, instead = null) {
    if (instead) startedTheirOwn(instead.groupKey, personIds);
    for (const personId of personIds) {
      clearRestTimer?.(personId);
      setRestTimer({ personId });
    }
    // Each at their own place in their own program, with that week's numbers.
    const slots = new Map(personIds.map((personId) => [personId, programFor(routine, personId, from).program]));
    timedPlay.start({
      routine,
      steps: buildPlaySteps(routine, personIds, routinesDoing((personId) => slots.get(personId)), undefined, account?.defaultUnit),
      people: personIds.map((personId) => ({ personId, freshWorkout: !hasLiveWorkout(personId), ...(slots.get(personId) ? { program: slots.get(personId) } : {}) })),
      activePersonId: personIds.some((id) => String(id) === String(activePersonId)) ? activePersonId : personIds[0],
    });
  }

  // `from`: the program workout tapped, { slot (lib/programEntries.js#runSlot), people }, the people doing that
  // program. None for a routine started on its own, which still counts where it is what's next (programFor).
  // `resume`: a tap that says Open, or Siri, goes back to the one under way also where "Who's doing this?" would ask.
  function startRoutine(tapped, given = null, { resume = false } = {}) {
    const own = given ? null : programsVersionOf(queryClient, activePersonId, tapped.id);
    const { routine, from } = own && startsVersion(tapped, own.routine) ? { ...own, routine: routineAsDone(own.routine) } : { routine: tapped, from: given };
    onceClear(routine, () => begin(routine, from), { asks: asksWho(routine), from, resume });
  }

  // Not where the routine is the family's and the program is one person's: the others have no copy to start.
  function startsVersion(listed, copy) {
    return !asksWho(listed) || copy.family === true;
  }

  // The run they are partway through, or null.
  const runUnderWay = activeRoutineId != null
    && isRunUnderWay({ personId: activePersonId, startedAt: routineRun?.startedAt, logged: routineLoggedSteps?.length > 0 })
    ? routineRun : null;

  function underWay(routine, from) {
    if (!runUnderWay) return null;
    const at = runUnderWay.program;
    const same = String(activeRoutineId) === String(routine.id)
      && (!from || !at || (at.workoutId === from.slot.workoutId && at.lap === from.slot.lap));
    return { same, name: activeRoutinesByPerson?.[activePersonId]?.routineName, counts: at != null && routineLoggedSteps?.length > 0 };
  }

  // `save(personIds)` answers with the saved routine, or nothing when it couldn't be saved or its page was left.
  function startNew(routine, save) {
    onceClear(routine, () => {
      if (asksWhoFirst) setAsking({ routine, save });
      else saveThenStart([activePersonId], save);
    }, { asks: asksWhoFirst });
  }

  async function saveThenStart(personIds, save) {
    setAsking(null);
    const routine = await save(personIds);
    if (!routine) return;
    if (personIds.length === 1 && String(personIds[0]) === String(activePersonId)) {
      startAlone(routine);
      return;
    }
    startTogether(routine, personIds);
    // Started only for others: the page a routine is saved from stays through a person switch (AppShell.jsx), so
    // their first step is opened here.
    if (!plays(routine) && !personIds.some((id) => String(id) === String(activePersonId))) navigate(firstPathOf(routine, personIds[0]));
  }

  function onceClear(routine, go, { asks, from = null, resume = false }) {
    if (timedPlay.run != null && String(timedPlay.run.routineId) === String(routine.id) && timedPlay.includes(activePersonId)) {
      timedPlay.openPlayer();
      return;
    }
    const theirs = somebodyElses ? `${possessive(somebodyElses.names)} ` : '';
    const name = `${theirs}${timedPlay.run?.routineName || (theirs ? 'routine' : 'A routine')}`;
    if (timedPlay.isPlaying) {
      openConfirm('End it in the player before starting another routine.', timedPlay.openPlayer, {
        title: `${name} is still playing`,
        confirmLabel: 'Open player',
        destructive: false,
      });
      return;
    }
    if (timedPlay.inReview && plays(routine)) {
      openConfirm('Save or discard it before starting another timed routine.', timedPlay.openPlayer, {
        title: `${name} isn't saved yet`,
        confirmLabel: 'Review it',
        destructive: false,
      });
      return;
    }
    const now = underWay(routine, from);
    if (now?.same && (!asks || resume)) {
      const { exercises } = routineAsDone(routine, routineSwaps);
      const step = exercises?.[routineIndex] ?? exercises?.[0];
      if (step) openExercise(step.exerciseId);
    } else if (now && !asks) {
      // Something done in a program's workout counts it as done, also when this is how it ends.
      const program = now.counts && programNamed(queryClient, activePersonId, runUnderWay.program.programId);
      openConfirm(`${routine.name} will take its place. ${program ? `The sets you logged are kept, and ${now.name ?? 'it'} counts as done in ${program}.` : 'The sets you logged are kept.'}`, () => onceTimed(routine, go), {
        title: now.name ? `End ${now.name}?` : 'End the routine you’re doing?',
        confirmLabel: `Start ${routine.name}`,
        destructive: false,
      });
    } else onceTimed(routine, go);
  }

  function onceTimed(routine, go) {
    const untimed = isTimedRoutine(routine) ? (routine.exercises ?? []).filter(needsTime).length : 0;
    if (untimed === 0) {
      go();
      return;
    }
    openConfirm(
      untimed === 1 ? 'It will wait for you instead of counting down.' : 'They will wait for you instead of counting down.',
      go,
      {
        title: untimed === 1 ? '1 step has no time set' : `${untimed} steps have no time set`,
        confirmLabel: 'Start anyway',
        destructive: false,
      },
    );
  }

  function begin(routine, from) {
    const group = joinable?.get(String(routine.id));
    if (!group) {
      startAsking(routine, from);
      return;
    }
    openConfirm('Join to do it together, or start one of your own.', () => navigate(followPath(group.groupKey, activePersonId)), {
      title: `${group.starterName ?? 'Someone'} is doing this now`,
      confirmLabel: 'Join',
      destructive: false,
      other: { label: 'Start mine', run: () => startAsking(routine, from, group) },
    });
  }

  function startAsking(routine, from, instead = null) {
    if (asksWho(routine)) {
      setAsking({ routine, from, instead });
      return;
    }
    startAlone(routine, from, instead);
  }

  function startAlone(routine, from = null, instead = null) {
    if (plays(routine)) {
      play(routine, [activePersonId], from, instead);
      return;
    }
    startForOne(routine.id, { routineName: routine.name, freshWorkout: !hasLiveWorkout(activePersonId), ...programFor(routine, activePersonId, from) });
    openFirstStep(routine);
  }

  // Each person's own first exercise: theirs may be an alternative (utils/stepAlternatives.js).
  function firstPathOf(routine, personId) {
    const theirs = (queryClient.getQueryData(queryKeys.routines(personId)) ?? []).find((r) => String(r.id) === String(routine.id));
    const step = (theirs ?? routine).exercises?.[0];
    return step ? exercisePath((theirs ? stepAsDone(step) : writtenStep(step)).exerciseId) : LOG_PATH;
  }

  function startTogether(routine, personIds, from = null, instead = null) {
    if (plays(routine)) {
      setAsking(null);
      play(routine, personIds, from, instead);
      return;
    }
    const first = routine.exercises?.[0]?.exerciseId;
    const holdingIncluded = personIds.some((id) => String(id) === String(activePersonId));
    startRoutineTogether(routine.id, {
      routineName: routine.name,
      people: personIds.map((personId) => ({ personId, freshWorkout: !hasLiveWorkout(personId), firstPath: firstPathOf(routine, personId), ...programFor(routine, personId, from) })),
      firstPath: first != null ? exercisePath(first) : LOG_PATH,
      // The person holding the device stays on screen when they are doing it too. Otherwise the first
      // person ticked is, and AppShell's person switch opens their first step.
      activePersonId: holdingIncluded ? activePersonId : personIds[0],
    });
    setAsking(null);
    if (holdingIncluded) openFirstStep(routine);
  }

  // Last time's group, as far as this login can log for them now; the person starting it the first
  // time (RoutineDto.lastTogether is empty), or when nobody from last time is still here. From a program, the
  // first time is everyone doing the program.
  function initialFor(routine, from) {
    const known = routine.lastTogether?.length ? routine.lastTogether : (from?.people ?? []);
    // Not somebody in the middle of it: a latecomer's Start began everybody's again (Nate, 2027-01-01).
    const last = known.filter((id) => pickable.some((p) => String(p.id) === String(id))
      && String(activeRoutinesByPerson?.[id]?.routineId) !== String(routine.id));
    if (last.length > 0) return last;
    return pickable.some((p) => String(p.id) === String(activePersonId)) ? [activePersonId] : [pickable[0]?.id];
  }

  const whoSheet = askingNow ? (
    <WhoIsDoingThisSheet
      routine={askingNow}
      people={pickable}
      initial={initialFor(askingNow, asking.from)}
      busyWith={activeRoutinesByPerson}
      hasDone={(id) => asking.from != null && String(id) !== String(activePersonId) && hasDone(queryClient, id, asking.from.slot) && !programFor(askingNow, id, asking.from).program}
      followsOnOwnPhone={plays(askingNow)}
      activePersonId={activePersonId}
      savesIt={!!asking.save}
      onStart={(ids) => (asking.save ? saveThenStart(ids, asking.save) : startTogether(askingNow, ids, asking.from, asking.instead))}
      onClose={() => setAsking(null)}
    />
  ) : null;

  // Whether the person on screen is in the middle of it, and the tap that takes them back (2.7's end user test, PRG-F4,
  // RTN-F2: Start there began it a second time). One in the player opens the player.
  const isUnderWay = (routine, from = null) => underWay(routine, from)?.same === true;
  const resumeRoutine = (routine, from = null) => startRoutine(routine, from, { resume: true });

  return { startRoutine, resumeRoutine, isUnderWay, startNew, startsVersion, runUnderWay, whoSheet };
}
