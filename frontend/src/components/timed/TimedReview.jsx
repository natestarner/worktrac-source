import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { namesText, stepNumberAt } from '../../utils/groupRun';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useExercises } from '../../hooks/useExercises';
import { useGoBack } from '../../hooks/useGoBack';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { useHistoryWithLive } from '../../hooks/useStatsFromHistory';
import { useStepperIncrements } from '../../hooks/useStepperIncrements';
import { useSuggestedWeights } from '../../hooks/useSuggestedWeights';
import { dispatchDurableWrite, LOG_SET_MUTATION_KEY } from '../../lib/queryClient';
import { isSessionEnded } from '../../lib/endedSessions';
import { flattenHistory } from '../../lib/historySync';
import { queryKeys } from '../../api/queryKeys';
import {
  askText,
  editRows,
  keepInstead,
  lineNeeds,
  lineTakesReps,
  lineText,
  needsNumbers,
  needsReps,
  needsWeight,
  reviewLines,
  reviewRows,
  reviewWrites,
  savedSummary,
  setEveryWeight,
  setsToSave,
  setsToSaveText,
  shownReps,
  shownSeconds,
  shownWeight,
  splitWeight,
  splitsWeight,
  swapRounds,
} from '../../utils/timedReview';
import { stepOptions, targetFor } from '../../utils/stepAlternatives';
import { keepStepChoice } from '../../lib/stepChoice';
import { raiseTargets } from '../../lib/raiseTarget';
import { madeBefore, noteMade } from '../../lib/outsideOffers';
import { easyEnough, liftedElsewhere, nextTarget, offerReason, offerTaken, offerText, rememberedWeights, remembers, setRemembers, takeOffer, targetAtLine } from '../../utils/nextWeights';
import { routineForSlot } from '../../utils/programNumbers';
import { planIncludes } from '../../utils/planFeatures';
import SwapSheet from '../swap/SwapSheet';
import { LOAD_BODYWEIGHT, loadTypeOf, weightLabel as nameOfWeight } from '../../utils/exerciseLoad';
import { MAIN, SECTIONS, SECTION_NAMES, isLoose, joinLoose, namesSections } from '../../utils/timedSteps';
import { formatRestTime } from '../../utils/datetime';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import { LOG_PATH } from '../log/searchRoute';
import { RoundWord, circuitTitle, reviewState, roundWord, targetText } from './playText';
import { usePutAwayRun } from './usePutAwayRun';
import { followPath } from './playRoutes';
import { capitalize } from '../../utils/accountVocab';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import Modal from '../shared/Modal';
import ExerciseThumb from '../shared/ExerciseThumb';
import { RoundHeadings, RoundLine, RoundSwitch } from '../routines/RoundLines';
import { finishProgramWorkout } from '../../lib/programEntries';
import TargetField from '../routines/TargetField';
import { PersonPillButton } from '../layout/PersonPillBar';
import { usePillGlide } from '../layout/usePillGlide';
import PersonCircle from '../shared/PersonCircle';
import Switch from '../shared/Switch';
import { IconArrowUp, IconChevronRight, IconMinimize, IconSwap } from '../shared/icons';
import { RoutineSection, StepSheetHead } from '../routines/RoutineParts';

// The review of a timed routine (phase 5, rebuilt from the review hand-off, Dec 11): each person's
// exercises, ready to save as sets. What a line means and what it saves is utils/timedReview.js; this
// draws it and saves.
//
// No edit mode (Nate: "get rid of the edit mechanism"): every line is one button that opens a bottom
// sheet for that person and exercise, where its rounds are turned off and its numbers changed. One
// person at a time, picked with the app's own person pills; someone on their own gets no pills.
// Sections, the repeat box, the line, the typed fields and the bottom bar are the routine builder's,
// so the two screens match.
//
// Reps nobody counted are not a blank: the line shows the time the timer kept, with a quiet "Add reps".
// A weight nobody knows is a BLANK, never required: an empty box where the number goes and "Add" on its
// line, and a gray count on the person's pill. Said once, in the app's ordinary colors: nothing is wrong,
// so never the warning ones (Nate, Dec 25: "those yellows are really harsh"). Save always saves; a
// blank is saved as not recorded.
//
// Saving is the ordinary durable log path (LOG_SET, one write per round, each at the time it ended),
// so it is the same in every connectivity mode: nothing here asks the network. The run stays on the
// device (TimedPlayContext persists it, edits included) until it is saved or discarded.

function usePeopleNames() {
  const { people } = useAuth();
  return useMemo(() => {
    const names = {};
    for (const p of people ?? []) names[String(p.id)] = p.name;
    return names;
  }, [people]);
}

// The run belongs to this person's workout in progress when that workout is open and is the one the
// server put the run in (`sessionId`, TimedPlayContext). Until the server has answered (a start still
// queued offline), it is the one that began no later than the run did. Otherwise (ended since, or a newer workout begun) the review's sets go to the
// run's own workout on the server, and History is where they show.
function runInLiveWorkout(queryClient, person) {
  const live = queryClient.getQueryData(queryKeys.liveSession(person.personId));
  if (!live || isSessionEnded(person.personId, live.id) || live.endedAt != null) return false;
  if (person.sessionId != null && live.id != null) return String(live.id) === String(person.sessionId);
  if (!live.startedAt || !person.startedAt) return true;
  return Date.parse(live.startedAt) <= Date.parse(person.startedAt) + 1000;
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

export default function TimedReview() {
  const play = useTimedPlay();
  const { run } = play;
  const names = usePeopleNames();
  const goBack = useGoBack();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { account } = useAuth();
  const { canWritePerson } = useAccountAccess();
  const { endRoutineFor, activePersonId, selectPerson, setLastTab } = useAppState();
  const { openConfirm, setEndSheet, showToast } = useUI();
  const { exercises } = useExercises();
  const putAwayRun = usePutAwayRun(queryClient);

  const defaultUnit = account?.defaultUnit || 'lb';
  const byId = useMemo(() => {
    const map = new Map();
    for (const e of exercises) map.set(String(e.id), e);
    return map;
  }, [exercises]);

  // Only people this phone may log for get a pill, and nothing is saved for anyone else (the Dec 8
  // test: a member could start a routine for someone she can't log for). The person using the phone
  // first, then the player's lane order.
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
      out[p.personId] = reviewRows(run, p.personId, {
        exerciseOf: (id) => byId.get(String(id)) ?? null,
        defaultUnit,
      });
    }
    return out;
  }, [run, byId, defaultUnit]);
  const linesOf = (personId) => reviewLines(rowsByPerson[personId] ?? []);

  // The person on the tab, and the line whose sheet is open: only what is on screen, nothing a reload
  // must keep (the edits themselves are on the run).
  const [tab, setTab] = useState(() => reviewPeople[0]?.personId ?? null);
  const [open, setOpen] = useState(null); // { personId, key }
  // Save runs once. Taps that land before the review unmounts would dispatch every set again: the
  // server keeps one (each write's idempotency key is its review key), but until then the queued
  // copies showed on the Log page and in the end sheet's count (Duet, Dec 11: three taps, "13 sets").
  const savedRef = useRef(false);
  const shown = reviewPeople.find((p) => String(p.personId) === String(tab)) ?? reviewPeople[0] ?? null;
  const pillsRef = useRef(null);
  usePillGlide(pillsRef, shown?.personId);

  // Next time (utils/nextWeights.js). On a trainer's account a planned weight is the trainer's to change.
  const keepPlanned = planIncludes(account?.plan, 'ROSTER');

  const alone = reviewPeople.length <= 1;
  const nameOf = (personId) => names[String(personId)] ?? 'Someone';
  const missingFor = (personId) => linesOf(personId).filter(lineNeeds).length;
  const missing = reviewPeople.reduce((n, p) => n + missingFor(p.personId), 0);
  const takesReps = missing === 0 && reviewPeople.some((p) => linesOf(p.personId).some(lineTakesReps));
  const setCount = reviewPeople.reduce((n, p) => n + setsToSave(linesOf(p.personId)), 0);
  // Whose sets those are: someone who logged nothing isn't one of them ("9 sets for 6 people", Duet).
  const savingFor = reviewPeople.filter((p) => setsToSave(linesOf(p.personId)) > 0);
  const anySaved = here.some((p) => (rowsByPerson[p.personId] ?? []).some((r) => r.saved));
  const awayNames = run.people.filter((p) => p.away && p.to == null).map((p) => nameOf(p.personId));

  function change(personId, indexes, patch) {
    play.replace((current) => current && editRows(current, personId, indexes, patch));
  }

  function discard() {
    openConfirm(
      `Nothing from this routine will be saved.${anySaved ? ' Sets saved during the workout stay in History.' : ''}`,
      putAwayRun,
      { title: 'Discard this routine?', confirmLabel: 'Discard', destructive: true },
    );
  }

  function save() {
    if (savedRef.current) return;
    savedRef.current = true;
    let you = null;
    // Everyone else whose workout this run is part of: the end sheet's "End routine & all
    // workouts" ends theirs with yours (Nate, Dec 7). Someone whose workout ended since, or who began
    // a newer one, is left alone -- their review's sets go to History either way.
    const alsoEnds = [];
    // Their routine cards, for the end sheet to page through beside yours (Nate, Dec 11).
    const others = [];
    const live = [];
    for (const person of here) {
      const rows = rowsByPerson[person.personId];
      const writable = canWritePerson(person.personId);
      if (writable) {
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
      }
      if (writable && runInLiveWorkout(queryClient, person)) live.push({ person, rows });
      // Over the moment it is saved, for everyone, whatever the end question is answered: the question
      // is only on screen, and a reload under it used to bring the routine's old step card back.
      endRoutineFor(person.personId, person.runKey);
    }
    // The question is asked for the person on screen when their workout holds the run, else for the
    // first person whose workout does. Asking only for the person on screen left every other open
    // workout running whenever the phone was on someone else (Duet, Dec 17: Save all, no question, both
    // workouts "In progress", and the next family run saved into them).
    const asked = live.find((l) => String(l.person.personId) === String(activePersonId)) ?? live[0] ?? null;
    for (const { person, rows } of live) {
      if (person === asked?.person) {
        you = { person, lines: reviewLines(rows) };
        continue;
      }
      alsoEnds.push(person.personId);
      const counted = savedSummary(reviewLines(rows));
      others.push({
        personId: person.personId,
        key: person.runKey,
        routineName: run.routineName,
        program: person.program ?? null,
        freshWorkout: !!person.freshWorkout,
        startedAt: run.startedAt,
        endedAt: run.endedAt ?? null,
        hadSets: counted.done > 0,
      });
    }
    play.clear();
    // The sheet's routine choices act on the person on screen, so the phone moves to whoever it asks.
    // Log is made their last tab, since the switch itself goes there (AppShell) after this navigate.
    if (you && String(you.person.personId) !== String(activePersonId)) {
      selectPerson?.(you.person.personId);
      setLastTab?.(LOG_PATH);
    }
    navigate(LOG_PATH);
    const gaps = missing > 0 ? `${missing === 1 ? '1 line was saved without all its' : `${missing} lines were saved without all their`} numbers.` : '';
    if (you) {
      // Routine complete: the routine's end question (Phase 1's finish), counted on exercises.
      const { done, total, skipped } = savedSummary(you.lines);
      setEndSheet({
        personId: you.person.personId,
        alsoEnds,
        ended: false,
        routine: {
          // Already saved: there is no routine left to go back to, so the question has no "Back
          // to routine" and closing it ends the routine (Duet, Dec 16: Back left the old routine
          // card on the Log page at step 1 of a routine that was over).
          saved: true,
          name: run.routineName ?? 'Routine',
          status: [
            `${done} of ${total} done`,
            skipped > 0 ? `${skipped} skipped` : null,
            missing > 0 ? `${missing} without all ${missing === 1 ? 'its' : 'their'} numbers` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          hadSets: done > 0,
          finished: total > 0 && done === total,
          gaps,
          // The run itself, which has already left this person's state (EndWorkoutSheet).
          run: {
            key: you.person.runKey,
            routineId: run.routineId,
            routineName: run.routineName,
            program: you.person.program ?? null,
            freshWorkout: !!you.person.freshWorkout,
            startedAt: run.startedAt,
            endedAt: run.endedAt ?? null,
          },
          others,
        },
      });
    } else {
      showToast(['Routine saved to History.', gaps].filter(Boolean).join(' '));
    }
  }

  const [swapping, setSwapping] = useState(false);
  // "What did Sam do?": these rounds become the exercise picked. The line's sheet stays open on them, under
  // the key the change gives them.
  function swapLine(personId, line, indexes, exercise, kept) {
    const own = run.steps[indexes[0]];
    play.replace((current) => {
      if (!current) return current;
      const swapped = swapRounds(current, personId, indexes, exercise);
      return line.stepId == null ? swapped : keepInstead(swapped, personId, line.stepId, kept);
    });
    setOpen({ personId, key: String(own.exerciseId) === String(exercise.exerciseId) ? line.base : `${line.base}:${exercise.exerciseId}` });
    setSwapping(false);
  }

  const openPerson = open ? reviewPeople.find((p) => String(p.personId) === String(open.personId)) : null;
  const openLine = openPerson ? linesOf(openPerson.personId).find((l) => l.key === open.key) : null;
  // Left someone else's routine (Leave, phase 6): the Leave confirm promises a way back before
  // saving, and this is it (Duet, Dec 16: the only way back was minimizing, then Join). It goes
  // through the follow page, the one way into a group, which reads the group live and says when it
  // has finished or can't be reached; that page then puts the player in this entry's place, so
  // Minimize leaves the player rather than landing on the review again.
  const leftGroup = run.group?.role === 'follower' && !!run.group.left;
  const leftAtStep = leftGroup ? stepNumberAt(run, run.seg) : null;
  function rejoin() {
    navigate(followPath(run.group.key, run.group.personId), { replace: true });
  }

  const rounds = run.rounds ?? 1;

  return (
    <section className="player player--review" aria-label="Routine review">
      <header className="player-top player-top--review">
        <div className="player-top-side" />
        <div className="player-heading">
          {/* The name alone: a long one is cut off, and "ended" at its end went with it (320px,
              Dec 13). Complete or Ended leads the line under it, which is never cut. */}
          <span className="player-routine-name">{run.routineName ?? 'Routine'}</span>
          <span className="player-step-count">
            <span>{capitalize(reviewState(run))}</span> · <span>Review and save</span>
          </span>
        </div>
        <div className="player-top-side player-top-side--end">
          <IconButton icon={IconMinimize} label="Minimize player" onClick={goBack} size={20} />
        </div>
      </header>

      <div className="review-body">
        <p className="review-intro">
          {missing > 0
            ? `${alone ? 'Check what you did.' : 'Check everyone’s sets.'} Fill in any blanks you know.`
            : takesReps
              ? 'Add reps if you counted, then save.'
              : alone
                ? 'Check what you did, then save it. Tap a line to change it.'
                : 'Check everyone’s sets, then save. Tap a line to change it.'}
        </p>
        {/* Said as what happens, not as what is happening now: this phone stops hearing the group
            once its review is published, so "is reviewing" stayed up after they had discarded
            (Duet, Dec 16). */}
        {awayNames.length > 0 && (
          <p className="review-away" role="note">
            {namesText(awayNames)}{' '}
            {awayNames.length === 1 ? 'reviews and saves on their own phone' : 'review and save on their own phones'}.
          </p>
        )}
        {leftGroup && (
          <div className="review-rejoin" role="note">
            <p className="review-rejoin-text">
              You left {run.group.starterName ? `${run.group.starterName}’s routine` : 'the routine'}
              {leftAtStep ? ` at step ${leftAtStep}` : ''}. You can go back to it until you save.
            </p>
            <Button variant="secondary" size="sm" onClick={rejoin}>
              Back to the routine
            </Button>
          </div>
        )}
        {!alone && (
          <div className="review-pills" ref={pillsRef} role="group" aria-label="People">
            {reviewPeople.map((p) => {
              const count = missingFor(p.personId);
              const name = nameOf(p.personId);
              return (
                <PersonPillButton
                  key={p.personId}
                  personId={p.personId}
                  name={name}
                  active={String(p.personId) === String(shown?.personId)}
                  onClick={() => setTab(p.personId)}
                  aria-label={count > 0 ? `${name}, ${plural(count, 'line has', 'lines have')} no numbers yet` : undefined}
                >
                  {count > 0 && (
                    <span className="review-pill-count" aria-hidden="true">
                      {count}
                    </span>
                  )}
                </PersonPillButton>
              );
            })}
          </div>
        )}
        {shown && (
          <PersonReview
            key={shown.personId}
            run={run}
            personId={shown.personId}
            lines={linesOf(shown.personId)}
            rounds={rounds}
            byId={byId}
            who={alone ? null : nameOf(shown.personId)}
            keepPlanned={keepPlanned}
            onOpen={(key) => setOpen({ personId: shown.personId, key })}
            onChange={(edit) => play.replace((current) => current && edit(current))}
          />
        )}
        <Button variant="ghost" size="sm" onClick={discard} className="review-discard">
          Discard this routine
        </Button>
      </div>

      <footer className="routine-builder-bar review-bar">
        <div className="routine-builder-total">
          <strong>{setsToSaveText(reviewPeople.flatMap((p) => linesOf(p.personId))) || 'No sets to save'}</strong>
          <span>
            {missing > 0
              ? 'Blanks are fine to leave'
              : setCount === 0
                ? 'Save still ends the routine'
                : alone
                  ? 'to your workout'
                  : savingFor.length === 1
                    ? `for ${nameOf(savingFor[0].personId)}`
                    : `for ${savingFor.length} people`}
          </span>
        </div>
        <Button variant="primary" onClick={save} className="routine-builder-save">
          {alone ? 'Save' : 'Save all'}
        </Button>
      </footer>

      {openLine && swapping && (
        <ReviewSwap
          run={run}
          line={openLine}
          personId={openPerson.personId}
          who={alone ? 'you' : nameOf(openPerson.personId)}
          byId={byId}
          catalog={exercises}
          onDone={(indexes, exercise, kept) => swapLine(openPerson.personId, openLine, indexes, exercise, kept)}
          onClose={() => setSwapping(false)}
        />
      )}
      {openLine && !swapping && (
        <ReviewSheet
          line={openLine}
          exercise={byId.get(String(openLine.exerciseId)) ?? { id: openLine.exerciseId }}
          context={[
            circuitTitle(openLine.circuit) || (namesSections(linesOf(openPerson.personId)) ? SECTION_NAMES[openLine.section] : null),
            openLine.rounds.length > 1 ? `${openLine.rounds.length} ${roundWord(openLine)}s` : null,
            openLine.note,
          ]
            .filter(Boolean)
            .join(' · ')}
          who={alone ? null : nameOf(openPerson.personId)}
          personId={openPerson.personId}
          split={splitsWeight(run, openPerson.personId, openLine)}
          onChange={(indexes, patch) => change(openPerson.personId, indexes, patch)}
          onEveryWeight={(weight) => play.replace((current) => current && setEveryWeight(current, openPerson.personId, openLine, weight))}
          onSwap={() => setSwapping(true)}
          onSplit={(split) => play.replace((current) => current && splitWeight(current, openPerson.personId, openLine, split))}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

// One person's lines, and what they leave for next time: a little more on the ones that were easy, and a switch
// that keeps the weights. The switch is there only when keeping them would change something.
function PersonReview({ run, personId, lines, rounds, byId, who, keepPlanned, onOpen, onChange }) {
  const { everyRoutine } = useRoutines(personId);
  const { weightIncrement } = useStepperIncrements(personId);
  const suggests = useSuggestedWeights(personId);
  const { programs } = usePrograms(personId);
  const { program, runKey } = run.people.find((p) => String(p.personId) === String(personId)) ?? {};
  const routine = routineForSlot(everyRoutine.find((r) => String(r.id) === String(run.routineId)), program, programs);
  const targets = new Map(lines.map((line) => [line.key, targetAtLine(routine, line, run.keep?.[personId])]));

  // What they have lifted, the sets still waiting to sync included, for the offer that goes by it.
  const { history, live } = useHistoryWithLive(personId);
  const lifted = useMemo(() => {
    const sessions = flattenHistory(history.history);
    return live ? [live, ...sessions.filter((s) => s.id !== live.id)] : sessions;
  }, [history.history, live]);
  const offers = new Map(suggests ? lines.map((line) => [line.key, offerFor(line)]) : []);

  function offerFor(line) {
    const target = targets.get(line.key);
    const how = { weightStep: weightIncrement, loadType: loadTypeOf(byId.get(String(line.exerciseId))) };
    const easy = easyEnough(target, line, how);
    if (easy) return easy;
    const elsewhere = liftedElsewhere(target, line, { ...how, sessions: lifted, keepPlanned });
    return elsewhere && !madeBefore({ personId, runKey, line }, elsewhere) ? elsewhere : null;
  }

  // Once on screen it has been made, whatever they do with it.
  useEffect(() => {
    noteMade(lines.filter((line) => offers.get(line.key)?.saw).map((line) => ({ personId, runKey, line, offer: offers.get(line.key) })));
  });

  function nextOf(line) {
    const offer = offers.get(line.key);
    if (!offer) return null;
    const take = (value) => onChange((current) => takeOffer(current, personId, line, value));
    return {
      text: offerText(offer),
      why: offerReason(offer),
      taken: offerTaken(run, personId, line) != null,
      onTake: () => take(offer),
      onUndo: () => take(null),
    };
  }

  const remember = remembers(run, personId);
  return (
    <>
      <ReviewList lines={lines} rounds={rounds} byId={byId} who={who} nextOf={nextOf} onOpen={onOpen} />
      {lines.some((line) => rememberedWeights(targets.get(line.key), line, { keepPlanned })) && (
        <div className="review-remember">
          <span>
            <strong>Remember these weights</strong>
            <small>They&rsquo;re filled in the next time you do this routine.</small>
          </span>
          <Switch
            label="Remember these weights"
            checked={remember}
            onChange={(on) => onChange((current) => setRemembers(current, personId, on))}
          />
        </div>
      )}
    </>
  );
}

// The lines under the builder's headings and containers: Warm-up, Workout and Cool-down, those it has, with a box
// for each circuit. Exercises on their own are plain rows, several sets of one too: their numbers say how many.
function ReviewList({ lines, rounds, byId, who, nextOf, onOpen }) {
  return (
    <div className="review-sections">
      {groupsIn(lines, rounds).map(({ section, circuit, loose, plays, lines: inGroup }) => {
        return (
          <RoutineSection
            key={circuit ? `circuit-${circuit.index}` : section}
            heading={circuit?.index > 0 ? null : SECTION_NAMES[section]}
            name={loose ? null : circuit?.name}
            repeats={plays > 1 && !loose}
            rounds={plays}
            status={circuit ? (plays > 1 ? `${plays} ${roundWord(circuit)}s` : 'Plays once') : undefined}
          >
            {inGroup.map((line) => (
              <ReviewLine
                key={line.key}
                line={line}
                exercise={byId.get(String(line.exerciseId)) ?? { id: line.exerciseId }}
                who={who}
                next={nextOf(line)}
                onOpen={() => onOpen(line.key)}
              />
            ))}
          </RoutineSection>
        );
      })}
    </div>
  );
}

// The lines in the order they played, together by section, and by circuit where the workout has them.
function groupsIn(lines, rounds) {
  const groups = SECTIONS.flatMap((section) => {
    const inSection = lines.filter((l) => l.section === section);
    const circuits = new Map(inSection.map((l) => [l.circuit?.index, l.circuit ?? null]));
    return [...circuits].map(([index, circuit]) => {
      const plays = circuit?.rounds ?? (section === MAIN ? rounds : 1);
      const here = inSection.filter((l) => l.circuit?.index === index);
      return { section, circuit, plays, loose: circuit ? circuit.loose === true : section === MAIN && isLoose({ rounds: plays }, here.length), lines: here };
    });
  });
  return joinLoose(groups, (list, group) => ({ ...list, lines: [...list.lines, ...group.lines] }));
}

// A line's numbers, with an empty box for each one nobody knows ("?" in lineText). Blanks side by side
// drop the comma between them. The button's own label says "missing", so the boxes are only drawn.
function LineNumbers({ text }) {
  return text
    .replace(/\?, (?=\?)/g, '? ')
    .split('?')
    .map((part, i) => (
      <Fragment key={i}>
        {i > 0 && <span className="review-blank" />}
        {part}
      </Fragment>
    ));
}

// `next`: a little more next time ({ text, why, taken, onTake, onUndo }), under the line and never in its button.
function ReviewLine({ line, exercise, who, next, onOpen }) {
  const { text, state } = lineText(line);
  const need = state === 'need';
  const takesReps = state === 'reps';
  const ask = askText(line.rounds);
  // One button, read as one sentence: "Lily, Dumbbell Goblet Squat, missing lb × 8, 8, 8, no weight
  // yet. Add" ("?" reads as missing, "–" as not done), or "Lily, Push-up, 0:30, 0:30. Add reps".
  const spoken = text.replace(/\?/g, 'missing').replace(/–/g, 'not done');
  const label = [who, line.exerciseName, line.insteadOf && `instead of ${line.insteadOf}`, line.note, `${spoken}${need ? `, no ${ask} yet. Add` : takesReps ? '. Add reps' : '. Edit'}`]
    .filter(Boolean)
    .join(', ');
  return (
    <li className="routine-step review-line">
      <button type="button" className="routine-step-open review-line-open pressable" aria-label={label} onClick={onOpen}>
        <ExerciseThumb exercise={exercise} />
        <span className="routine-step-text">
          <span className="routine-step-name">{line.exerciseName}</span>
          <span className={`review-line-values${state === 'off' ? ' review-line-values--off' : ''}`}>
            <LineNumbers text={text} />
            {line.note ? ` · ${line.note}` : ''}
          </span>
          {line.insteadOf && <span className="review-line-instead">Instead of {line.insteadOf}</span>}
        </span>
        {need || takesReps ? (
          <span className={`review-line-add${takesReps ? ' review-line-add--optional' : ''}`} aria-hidden="true">
            {takesReps ? 'Add reps' : 'Add'}
          </span>
        ) : (
          <IconChevronRight size={18} className="routine-step-chevron" />
        )}
      </button>
      {next && (
        <div className="review-next">
          {next.taken ? (
            <>
              <span className="review-next-taken" role="status">
                {next.text}
              </span>
              <button type="button" className="target-offer target-offer--undo pressable" aria-label={`Undo ${line.exerciseName}, ${next.text}`} onClick={next.onUndo}>
                Undo
              </button>
            </>
          ) : (
            <>
              <button type="button" className="target-offer pressable" aria-label={`${line.exerciseName}: try ${next.text}`} onClick={next.onTake}>
                <IconArrowUp size={14} />
                Try {next.text}
              </button>
              {next.why && <small className="review-next-why">{next.why}</small>}
            </>
          )}
        </div>
      )}
    </li>
  );
}

// "What did Sam do?": the same choices as everywhere, for the rounds left on. Held here until Done. A round
// already saved from the Log page keeps the exercise it was saved with, so it isn't offered.
function ReviewSwap({ run, line, personId, who, byId, catalog, onDone, onClose }) {
  const rounds = line.rounds.map((row, i) => ({ row, n: row.round ?? i + 1 })).filter(({ row }) => !row.saved);
  const step = run.steps[rounds[0].row.index];
  const now = byId.get(String(line.exerciseId));
  const [picked, setPicked] = useState({ exerciseId: line.exerciseId, exerciseName: line.exerciseName, trackingType: now?.trackingType ?? null });
  const [on, setOn] = useState(() => rounds.map(({ row }) => row.index));
  const usual = step.chosen?.[personId] ?? step;
  const isUsual = String(usual.exerciseId) === String(picked.exerciseId);
  const [keep, setKeep] = useState(() => String(run.keep?.[personId]?.[line.stepId]?.exerciseId) === String(line.exerciseId));
  return (
    <SwapSheet
      title={`What did ${who} do?`}
      options={stepOptions({ ...step, chosen: step.chosen?.[personId] }, picked)}
      value={picked.exerciseId}
      onPick={setPicked}
      exerciseOf={(id) => byId.get(String(id))}
      catalog={catalog}
      detailOf={(option) => targetText(targetFor(step, personId, option))}
      keep={line.stepId == null || isUsual ? null : { on: keep, onChange: setKeep, usual: usual.exerciseName }}
      onClose={onClose}
      onDone={() => onDone(on, picked, keep && !isUsual ? picked : null)}
    >
      {rounds.length > 1 && (
        <div className="swap-rounds" role="group" aria-label={`Which ${roundWord(line)}s`}>
          <span className="review-field-label">{RoundWord(line)}s</span>
          <span className="swap-rounds-list">
            {rounds.map(({ row, n }) => (
              <button
                key={row.index}
                type="button"
                className="swap-round pressable"
                aria-pressed={on.includes(row.index)}
                // The last one on stays on: with none there is nothing to swap.
                onClick={() =>
                  setOn((list) => (!list.includes(row.index) ? [...list, row.index].sort((a, b) => a - b) : list.length > 1 ? list.filter((i) => i !== row.index) : list))
                }
              >
                {RoundWord(line)} {n}
              </button>
            ))}
          </span>
        </div>
      )}
    </SwapSheet>
  );
}

// The sheet for one person's exercise: the builder's step sheet, holding the weight (once for every
// round, or per round), each round's check and reps or time, and turning the whole exercise off.
function ReviewSheet({ line, exercise, context, who, personId, split, onChange, onEveryWeight, onClose, onSplit, onSwap }) {
  // Which round's time picker is open: nothing a reload must keep.
  const [timeFor, setTimeFor] = useState(null);
  const rounds = line.rounds;
  const many = rounds.length > 1;
  const open = rounds.filter((r) => !r.saved);
  const openIndexes = open.map((r) => r.index);
  const allOff = !open.some((r) => r.ticked);
  const unit = rounds[0].unit;
  const weightLabel = nameOfWeight(line.timed ? LOAD_BODYWEIGHT : loadTypeOf(exercise), unit);
  const timeRow = rounds.find((r) => r.index === timeFor);

  function weightField(row, ariaLabel) {
    const missing = row ? needsWeight(row) : open.some(needsWeight);
    return (
      <span className={`review-num${missing ? ' review-num--need' : ''}`}>
        <TargetField
          ariaLabel={ariaLabel}
          value={row ? row.weight : (open[0]?.weight ?? null)}
          decimal
          allowZero
          onCommit={(weight) => (row ? onChange([row.index], { weight }) : onEveryWeight(weight))}
        />
      </span>
    );
  }

  function repsField(row, ariaLabel) {
    const missing = needsReps(row);
    return (
      <span className={`review-num${missing ? ' review-num--need' : ''}`}>
        <TargetField
          ariaLabel={ariaLabel}
          value={row.reps}
          allowZero
          onCommit={(reps) => onChange([row.index], { reps })}
        />
      </span>
    );
  }

  function check(row, label) {
    return (
      <button
        type="button"
        className="review-check pressable"
        aria-pressed={row.ticked}
        aria-label={`${label} done`}
        onClick={() => onChange([row.index], { ticked: !row.ticked })}
      >
        <span className={`review-check-mark${row.ticked ? ' review-check-mark--on' : ''}`} aria-hidden="true" />
      </button>
    );
  }

  const offNote = (row) => (row.ticked ? null : row.skipped ? 'Skipped' : 'Turned off');

  function savedValue(row) {
    if (line.timed) return formatRestTime(shownSeconds(row));
    const w = shownWeight(row);
    return Number(w) > 0 ? `${w} ${unit} × ${shownReps(row)}` : `${shownReps(row)} reps`;
  }

  return (
    // initialFocus="dialog": its first control is the Weight field, and landing there scrolled the
    // sheet down to reveal it while it rose, hiding the hint at its top (Duet, Dec 13), and would
    // raise the keyboard on an iPhone before anyone asked for it.
    <Modal align="bottom" width={480} title={line.exerciseName} onClose={onClose} initialFocus="dialog">
      <StepSheetHead
        exercise={exercise}
        contextClassName="review-sheet-context"
        context={
          <>
            {who && (
              <span className="review-sheet-who">
                <PersonCircle personId={personId} size={20} />
                {who}
              </span>
            )}
            {who && context ? ' · ' : ''}
            {context}
          </>
        }
        end={
          open.length > 0 && (
            <Button variant="ghost" size="sm" className="review-swap" onClick={onSwap}>
              <IconSwap size={16} />
              Swap
            </Button>
          )
        }
      >
        {line.insteadOf && <span className="routine-step-muscles">Instead of {line.insteadOf}</span>}
      </StepSheetHead>

      {open.some(needsNumbers) && (
        <p className="review-sheet-hint">
          {lineTakesReps(line) ? 'Add reps if you counted. The time is saved either way.' : 'Fill in what you know. A blank saves as not recorded.'}
        </p>
      )}

      {line.showsWeight && !line.timed && open.length > 1 && (
        <RoundSwitch label={`Different weight each ${roundWord(line)}`} checked={split} onChange={onSplit} />
      )}
      {line.showsWeight && !split && open.length > 0 && (
        <div className="review-field-row">
          <span className="review-field-label">
            {weightLabel}
            {many && <small>Every {roundWord(line)}</small>}
          </span>
          {weightField(null, many ? `${weightLabel}, every ${roundWord(line)}` : weightLabel)}
        </div>
      )}

      {/* Over the rounds' boxes, what they hold: a lone "?" box beside "Round 1" said nothing about
          being reps (Duet, Dec 11). Each box is named for a screen reader already ("Reps, Round 1"). */}
      {many && !split && !line.timed && open.length > 0 && (
        <div className="review-rounds-head" aria-hidden="true">
          <span className="review-num">Reps</span>
        </div>
      )}
      {split && <RoundHeadings weight={weightLabel} checks />}
      {rounds.map((row, i) => {
        // Its own number: a swap can leave a line with rounds 2 and 3.
        const label = many ? `${RoundWord(line)} ${row.round ?? i + 1}` : line.timed ? 'Time' : 'Reps';
        if (row.saved) {
          return (
            <div key={row.index} className="review-field-row">
              {many && (
                <span className="review-check">
                  <span className="review-check-mark review-check-mark--saved" aria-hidden="true" />
                </span>
              )}
              <span className="review-field-label">
                {label}
                <small>Saved during the workout. Change it in History.</small>
              </span>
              <span className="review-saved-value">{savedValue(row)}</span>
            </div>
          );
        }
        if (split) {
          return (
            <RoundLine
              key={row.index}
              check={check(row, label)}
              label={label}
              note={offNote(row)}
              off={!row.ticked}
              weight={weightField(row, `${weightLabel}, ${label}`)}
              reps={repsField(row, `Reps, ${label}`)}
            />
          );
        }
        return (
          <div key={row.index} className={`review-field-row${row.ticked ? '' : ' review-field-row--off'}`}>
            {many && check(row, label)}
            <span className="review-field-label">
              {label}
              {offNote(row) && <small>{offNote(row)}</small>}
            </span>
            {line.timed ? (
              <Button
                variant="secondary"
                className="review-time"
                aria-label={many ? `Time, ${label}` : 'Time'}
                onClick={() => setTimeFor(row.index)}
              >
                {formatRestTime(shownSeconds(row))}
              </Button>
            ) : (
              repsField(row, many ? `Reps, ${label}` : 'Reps')
            )}
          </div>
        );
      })}

      {line.timed && (
        <p className="routine-step-hint">A countdown counts as held for its whole time. Stopped early? Lower it here.</p>
      )}

      <div className="step-editor-buttons">
        {open.length > 0 &&
          (allOff ? (
            <Button variant="secondary" onClick={() => onChange(openIndexes, { ticked: true })}>
              Save this after all
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => onChange(openIndexes, { ticked: false })}>
              {many ? `Don’t save any ${roundWord(line)}s` : 'Don’t save this'}
            </Button>
          ))}
        <Button variant="primary" onClick={onClose} className="step-editor-done">
          Done
        </Button>
      </div>

      {timeRow && (
        <DurationPickerSheet
          title="Time"
          valueSeconds={shownSeconds(timeRow)}
          onChange={(seconds) => onChange([timeRow.index], { seconds: seconds || null })}
          onClose={() => setTimeFor(null)}
        />
      )}
    </Modal>
  );
}
