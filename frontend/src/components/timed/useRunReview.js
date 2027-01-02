import { useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { dispatchDurableWrite, LOG_SET_MUTATION_KEY } from '../../lib/queryClient';
import { endWorkoutNow } from '../../lib/endWorkout';
import { isSessionEnded } from '../../lib/endedSessions';
import { tryHaptic } from '../../lib/haptics';
import { askForReviewAfterWorkout, noteWorkoutEnded } from '../../lib/reviewPrompt';
import { tryForceUpdate } from '../../lib/swUpdate';
import { keepStepChoice } from '../../lib/stepChoice';
import { raiseTargets } from '../../lib/raiseTarget';
import { finishProgramWorkout } from '../../lib/programEntries';
import { queryKeys } from '../../api/queryKeys';
import { nextTarget } from '../../utils/nextWeights';
import { routineForSlot } from '../../utils/programNumbers';
import { planIncludes } from '../../utils/planFeatures';
import { lineNeeds, needsWeight, reviewLines, reviewRows, reviewWrites, savedSummary } from '../../utils/timedReview';
import { LOG_PATH } from '../log/searchRoute';
import { usePutAwayRun } from './usePutAwayRun';

// A timed routine that is over and not saved yet: whose sets this phone saves, what each of them did, and the two
// ways out. The finish (TimedFinish.jsx) and the page behind it where numbers are changed (TimedReview.jsx) both read
// it, so they can't disagree.
//
// Saving is the ordinary durable log path (LOG_SET, one write per round, each at the time it ended), so it is the
// same in every connectivity mode: nothing here asks the network. The run stays on the device (TimedPlayContext
// persists it, edits included) until it is saved or discarded.
export function useRunReview() {
  const { run } = useTimedPlay();
  const { people, account } = useAuth();
  const { activePersonId } = useAppState();
  const { canWritePerson } = useAccountAccess();
  const { exercises } = useExercises();
  const defaultUnit = account?.defaultUnit || 'lb';

  const byId = useMemo(() => {
    const map = new Map();
    for (const e of exercises) map.set(String(e.id), e);
    return map;
  }, [exercises]);

  // Only people this phone may log for, and nothing is saved for anyone else (the Dec 8 test: a member could start a
  // routine for someone she can't log for). The person using the phone first, then the player's lane order.
  // Someone following on their own phone (phase 6, `away`) reviews and saves there: this phone saves
  // nothing for them, and ends nothing of theirs (their phone owns their run and their workout).
  const here = useMemo(() => run.people.filter((p) => !p.away), [run.people]);
  const reviewPeople = useMemo(() => {
    const writable = here.filter((p) => canWritePerson(p.personId));
    const mine = writable.filter((p) => String(p.personId) === String(activePersonId));
    return [...mine, ...writable.filter((p) => String(p.personId) !== String(activePersonId))];
  }, [here, canWritePerson, activePersonId]);

  const rowsByPerson = useMemo(() => {
    const out = {};
    for (const p of run.people) {
      out[p.personId] = reviewRows(run, p.personId, { exerciseOf: (id) => byId.get(String(id)) ?? null, defaultUnit });
    }
    return out;
  }, [run, byId, defaultUnit]);
  const linesByPerson = useMemo(
    () => Object.fromEntries(Object.entries(rowsByPerson).map(([id, rows]) => [id, reviewLines(rows)])),
    [rowsByPerson],
  );
  const linesOf = (personId) => linesByPerson[personId] ?? [];
  const missingFor = (personId) => linesOf(personId).filter(lineNeeds).length;
  const nameOf = (personId) => people?.find((p) => String(p.id) === String(personId))?.name ?? 'Someone';

  return {
    here,
    reviewPeople,
    rowsByPerson,
    linesOf,
    missingFor,
    missing: reviewPeople.reduce((n, p) => n + missingFor(p.personId), 0),
    missingWeight: reviewPeople.some((p) => linesOf(p.personId).some((l) => l.rounds.some(needsWeight))),
    anySaved: here.some((p) => (rowsByPerson[p.personId] ?? []).some((r) => r.saved)),
    alone: reviewPeople.length <= 1,
    awayNames: run.people.filter((p) => p.away && p.to == null).map((p) => nameOf(p.personId)),
    nameOf,
    byId,
    exercises,
    // Next time (utils/nextWeights.js). On a trainer's account a planned weight is the trainer's to change.
    keepPlanned: planIncludes(account?.plan, 'ROSTER'),
  };
}

// The run belongs to this person's workout in progress when that workout is open and is the one the
// server put the run in (`sessionId`, TimedPlayContext). Until the server has answered (a start still
// queued offline), it is the one that began no later than the run did. Otherwise (ended since, or a newer workout begun) the review's sets go to the
// run's own workout on the server, and History is where they show.
export function runInLiveWorkout(queryClient, person) {
  const live = queryClient.getQueryData(queryKeys.liveSession(person.personId));
  if (!live || isSessionEnded(person.personId, live.id) || live.endedAt != null) return false;
  if (person.sessionId != null && live.id != null) return String(live.id) === String(person.sessionId);
  if (!live.startedAt || !person.startedAt) return true;
  return Date.parse(live.startedAt) <= Date.parse(person.startedAt) + 1000;
}

// A workout this routine began is over when the routine is, however long the finish then stood on the screen: the
// card, History and Apple Health all say the same length. One that was already under way ends at the tap.
// So does one that went on by hand after it (the routine minimized, a set logged on Log). Null: now.
export function workoutEndOf(queryClient, run, person) {
  if (!person.freshWorkout || !run.endedAt) return null;
  const wentOn = queryClient
    .getMutationCache()
    .findAll({ mutationKey: LOG_SET_MUTATION_KEY })
    .some(({ state: { variables: set } }) => set?.personId === person.personId && Date.parse(set.clientLoggedAt) > run.endedAt);
  return wentOn ? null : run.endedAt;
}

// `save({ end, setCount })`: Done ends the workout of everyone whose workout holds the run, Keep logging leaves them
// open. Someone whose workout ended since, or who began a newer one, is left alone: their sets go to History either way.
// `beforeLeaving` runs the moment before the page is left, for the card that flies into History. `finishers`: whoever
// finished a whole program with this, for the page that says so (programs/ProgramFinish.jsx), which then stands in for
// the toast, and waits with the rating ask and the update until it closes (SessionBar).
export function useSaveRun({ here, rowsByPerson, missing, keepPlanned }) {
  const play = useTimedPlay();
  const { run } = play;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canWritePerson } = useAccountAccess();
  const { endRoutineFor, setRestTimer, forgetDraft } = useAppState();
  const { clearRestTimer, showToast, setEndSheet } = useUI();
  // Once. Taps that land before the page leaves would dispatch every set again: the server keeps one (each write's
  // idempotency key is its review key), but until then the queued copies showed on the Log page (Duet, Dec 11: three
  // taps, "13 sets").
  const savedRef = useRef(false);

  return function save({ end, setCount = 0, beforeLeaving, finishers = [] }) {
    if (savedRef.current) return;
    savedRef.current = true;
    const live = [];
    // Read before anything of this review is queued.
    const endsAt = new Map(here.map((person) => [person, workoutEndOf(queryClient, run, person)]));
    for (const person of here) {
      const rows = rowsByPerson[person.personId];
      if (canWritePerson(person.personId)) {
        for (const vars of reviewWrites(run, person.personId, rows)) {
          dispatchDurableWrite(queryClient, LOG_SET_MUTATION_KEY, vars);
        }
        // Not on whether anything is left to send: a run can have saved every set as it went.
        if (person.program && savedSummary(reviewLines(rows)).done > 0) {
          finishProgramWorkout(
            queryClient,
            person.personId,
            { key: person.runKey, routineName: run.routineName, program: person.program },
            run.endedAt ? new Date(run.endedAt).toISOString() : null,
          );
        }
        // "Keep for next time", which only a saved review keeps.
        for (const [stepId, exercise] of Object.entries(run.keep?.[person.personId] ?? {})) {
          keepStepChoice(queryClient, { personId: person.personId, routineId: run.routineId, stepId: Number(stepId), exercise });
        }
        // Their weights for next time, after the sets: the workout keeps what they were aiming for in it.
        const held = queryClient.getQueryData(queryKeys.routines(person.personId))?.find((r) => String(r.id) === String(run.routineId));
        const routine = routineForSlot(held, person.program, queryClient.getQueryData(queryKeys.programs(person.personId)));
        const moves = reviewLines(rows).map((line) => ({ line, next: nextTarget(run, person.personId, line, routine, { keepPlanned }) }));
        raiseTargets(
          queryClient,
          moves.filter(({ next }) => next).map(({ line, next }) => ({
            personId: person.personId,
            routineId: run.routineId,
            stepId: line.stepId,
            exercise: { exerciseId: line.exerciseId, exerciseName: line.exerciseName },
            ...next,
          })),
        );
        if (runInLiveWorkout(queryClient, person)) live.push(person);
      }
      // Over the moment it is saved, for everyone: a reload used to bring the routine's old step card back.
      endRoutineFor(person.personId, person.runKey);
    }

    const ending = end ? live.map((person) => ({ person, endedAt: endsAt.get(person) })) : [];
    // After the sets above, which are queued by now, so the End reaches the server behind them and marks them as the
    // ended workout's (endWorkout.js).
    for (const { person, endedAt } of ending) {
      endWorkoutNow(
        person.personId,
        {
          clearRestTimer,
          clearAppRestTimer: () => setRestTimer({ personId: person.personId }),
          endedAt: endedAt == null ? null : new Date(endedAt).toISOString(),
        },
        queryClient,
      );
      forgetDraft(person.personId);
    }

    beforeLeaving?.();
    play.clear();
    navigate(LOG_PATH);

    const gaps = missing > 0 ? `${missing === 1 ? '1 line was saved without all its' : `${missing} lines were saved without all their`} numbers.` : '';
    const where = ending.length > 1 ? 'Workouts saved to History' : ending.length === 1 ? 'Workout saved to History' : live.length > 0 ? 'Saved. Your workout is still going' : 'Routine saved to History';
    const celebrates = finishers.length > 0;
    if (gaps || !celebrates) showToast(gaps ? `${where}. ${gaps}` : where);
    const showFinish = (reviewDue) => setEndSheet({ personId: finishers[0].personId, ended: true, goesOn: ending.length === 0, done: { finishers, goesOn: ending.length === 0, reviewDue } });
    if (ending.length === 0) {
      if (celebrates) showFinish(false);
      return;
    }
    // What an End on the end sheet does (EndWorkoutSheet, SessionBar): a softer tick than a PR's, the rating ask when
    // it is due, and the update that waits for somebody to be done.
    tryHaptic('complete');
    const due = noteWorkoutEnded({ setCount });
    if (celebrates) {
      showFinish(due);
      return;
    }
    askForReviewAfterWorkout({ due });
    tryForceUpdate(queryClient, ending[0].person.personId);
  };
}

// Discard, asked first; and `putAway` alone, for a routine with nothing in it to lose.
export function useDiscardRun(anySaved) {
  const putAway = usePutAwayRun(useQueryClient());
  const { openConfirm } = useUI();
  const discard = () =>
    openConfirm(
      `Nothing from this routine will be saved.${anySaved ? ' Sets saved during the workout stay in History.' : ''}`,
      putAway,
      { title: 'Discard this routine?', confirmLabel: 'Discard', destructive: true },
    );
  return { discard, putAway };
}
