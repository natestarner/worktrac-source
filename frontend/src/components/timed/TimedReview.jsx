import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useGoBack } from '../../hooks/useGoBack';
import { usePrograms } from '../../hooks/usePrograms';
import { useRoutines } from '../../hooks/useRoutines';
import { useHistoryWithLive } from '../../hooks/useStatsFromHistory';
import { useStepperIncrements } from '../../hooks/useStepperIncrements';
import { useSuggestedWeights } from '../../hooks/useSuggestedWeights';
import { flattenHistory } from '../../lib/historySync';
import {
  askText,
  editRows,
  keepInstead,
  lineTakesReps,
  lineText,
  needsNumbers,
  needsReps,
  needsWeight,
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
import { madeBefore, noteMade } from '../../lib/outsideOffers';
import {
  easyEnough,
  liftedElsewhere,
  offerReason,
  offerTaken,
  offerText,
  rememberedWeights,
  remembers,
  setRemembers,
  takeOffer,
  targetAtLine,
} from '../../utils/nextWeights';
import { routineForSlot } from '../../utils/programNumbers';
import SwapSheet from '../swap/SwapSheet';
import { LOAD_BODYWEIGHT, loadTypeOf, weightLabel as nameOfWeight } from '../../utils/exerciseLoad';
import { MAIN, SECTIONS, SECTION_NAMES, isLoose, joinLoose, namesSections } from '../../utils/timedSteps';
import { formatRestTime } from '../../utils/datetime';
import DurationPickerSheet from '../shared/DurationPickerSheet';
import { RoundWord, circuitTitle, reviewState, roundWord, targetText } from './playText';
import { capitalize } from '../../utils/accountVocab';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import Modal from '../shared/Modal';
import ExerciseThumb from '../shared/ExerciseThumb';
import { RoundHeadings, RoundLine, RoundSwitch } from '../routines/RoundLines';
import TargetField from '../routines/TargetField';
import { PersonPillButton } from '../layout/PersonPillBar';
import { usePillGlide } from '../layout/usePillGlide';
import PersonCircle from '../shared/PersonCircle';
import Switch from '../shared/Switch';
import { IconArrowUp, IconChevronRight, IconMinimize, IconSwap } from '../shared/icons';
import { RoutineSection, StepSheetHead } from '../routines/RoutineParts';
import { useRunReview } from './useRunReview';

// The numbers behind a timed routine's finish (TimedFinish.jsx, which opens it and which its Done goes back to): each
// person's exercises, about to be saved as sets. What a line means and what it saves is utils/timedReview.js; whose
// sets, and the saving itself, useRunReview.js. Every change is on the run at once, so there is nothing to save here.
//
// No edit mode (Nate: "get rid of the edit mechanism"): every line is one button that opens a bottom
// sheet for that person and exercise, where its rounds are turned off and its numbers changed. One
// person at a time, picked with the app's own person pills; someone on their own gets no pills.
// Sections, the repeat box, the line, the typed fields and the bottom bar are the routine builder's,
// so the two screens match.
//
// Reps nobody counted are not a blank: the line shows the time the timer kept, with a quiet "Log reps".
// A weight nobody knows is a BLANK, never required: an empty box where the number goes and "Add" on its
// line, and a gray count on the person's pill. Said once, in the app's ordinary colors: nothing is wrong,
// so never the warning ones (Nate, Dec 25: "those yellows are really harsh"). A blank is saved as not recorded.

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

export default function TimedReview() {
  const play = useTimedPlay();
  const { run } = play;
  const goBack = useGoBack();
  const { reviewPeople, linesOf, missingFor, missing, alone, nameOf, byId, exercises, keepPlanned } = useRunReview();

  // The person on the tab, and the line whose sheet is open: only what is on screen, nothing a reload
  // must keep (the edits themselves are on the run). It opens on whoever's card was up on the finish.
  const [tab, setTab] = useState(() => run.reviewOf ?? reviewPeople[0]?.personId ?? null);
  const [open, setOpen] = useState(null); // { personId, key }
  const shown = reviewPeople.find((p) => String(p.personId) === String(tab)) ?? reviewPeople[0] ?? null;
  const pillsRef = useRef(null);
  usePillGlide(pillsRef, shown?.personId);

  // Opened from the finish, which can be scrolled down to the button that leads here.
  useLayoutEffect(() => {
    window.scrollTo(0, 0); // in braces: newer browsers answer with a promise, which an effect may not return
  }, []);

  const takesReps = missing === 0 && reviewPeople.some((p) => linesOf(p.personId).some(lineTakesReps));
  // Whose sets those are: someone who logged nothing isn't one of them ("9 sets for 6 people", Duet).
  const savingFor = reviewPeople.filter((p) => setsToSave(linesOf(p.personId)) > 0);

  function change(personId, indexes, patch) {
    play.replace((current) => current && editRows(current, personId, indexes, patch));
  }

  // Back to the finish, which from now on takes a blank for an answer (`reviewed`).
  function backToFinish() {
    play.replace((current) => current && { ...current, celebrated: false, reviewed: true });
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
            <span>{capitalize(reviewState(run))}</span> · <span>{takesReps ? 'Log reps' : 'Your sets'}</span>
          </span>
        </div>
        <div className="player-top-side player-top-side--end">
          <IconButton icon={IconMinimize} label="Minimize player" onClick={goBack} size={20} />
        </div>
      </header>

      <div className="review-body">
        <p className="review-intro">
          {missing > 0
            ? 'Fill in any blanks you know.'
            : takesReps
              ? 'Log reps for anything you counted. Tap a line.'
              : 'Tap a line to change it.'}
        </p>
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
      </div>

      <footer className="routine-builder-bar review-bar">
        <div className="routine-builder-total">
          <strong>{setsToSaveText(reviewPeople.flatMap((p) => linesOf(p.personId))) || 'No sets'}</strong>
          <span>
            {missing > 0
              ? 'Blanks are fine to leave'
              : alone || savingFor.length === 0
                ? 'in this routine'
                : savingFor.length === 1
                  ? `for ${nameOf(savingFor[0].personId)}`
                  : `for ${savingFor.length} people`}
          </span>
        </div>
        <Button variant="primary" onClick={backToFinish} className="routine-builder-save">
          Done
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
  // yet. Add" ("?" reads as missing, "–" as not done), or "Lily, Push-up, 0:30, 0:30. Log reps".
  const spoken = text.replace(/\?/g, 'missing').replace(/–/g, 'not done');
  const label = [who, line.exerciseName, line.insteadOf && `instead of ${line.insteadOf}`, line.note, `${spoken}${need ? `, no ${ask} yet. Add` : takesReps ? '. Log reps' : '. Edit'}`]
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
            {takesReps ? 'Log reps' : 'Add'}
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

  // A number typed for a round that is off says they did it: kept in a box that then saved nothing, it was dropped
  // without a word. The check beside it still turns it off.
  const typed = (row, patch, value) => onChange([row.index], value > 0 && !row.ticked ? { ...patch, ticked: true } : patch);

  function weightField(row, ariaLabel) {
    const missing = row ? needsWeight(row) : open.some(needsWeight);
    return (
      <span className={`review-num${missing ? ' review-num--need' : ''}`}>
        <TargetField
          ariaLabel={ariaLabel}
          value={row ? row.weight : (open[0]?.weight ?? null)}
          decimal
          allowZero
          onCommit={(weight) => (row ? typed(row, { weight }, weight) : onEveryWeight(weight))}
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
          onCommit={(reps) => typed(row, { reps }, reps)}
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
          {lineTakesReps(line) ? 'Log reps if you counted. The time is saved either way.' : 'Fill in what you know. A blank saves as not recorded.'}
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

      {line.timed && open.some((row) => row.countdown) && (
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
          onChange={(seconds) => typed(timeRow, { seconds: seconds || null }, seconds)}
          onClose={() => setTimeFor(null)}
        />
      )}
    </Modal>
  );
}
