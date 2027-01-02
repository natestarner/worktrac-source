import { useId, useState } from 'react';
import Button from '../shared/Button';
import LetThemKnow from '../shared/LetThemKnow';
import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import PersonCircle from '../shared/PersonCircle';
import { IconArrowRight, IconCalendar, IconChevronRight, IconCopy, IconImage, IconLink, IconPencil, IconRepeat, IconShare, IconSkipBack, IconStop, IconTrash, IconUsers } from '../shared/icons';
import { COVER_HINT, canChooseCover } from '../covers/coverMenu';
import { useCanBeTold } from '../../hooks/useCanBeTold';
import { hasReminders } from '../../lib/native';
import { WEEKDAYS, nextDay, planOf, weeksIn } from '../../utils/programPlan';
import RemindMe from './RemindMe';
import MenuRow from './MenuRow';
import RoutinePickList from './RoutinePickList';
import { namesText } from '../../utils/groupRun';
import { daysMeaning, slotName, slotText, trainingDaysHint, trainingDaysText, weekLine } from '../../utils/programWords';

// A program's bottom sheets, in the routine menu's own rows (.routine-menu).

// One workout still to do, or skipped: do it now, or say it is done, or leave it. `nextName` is what stays next when this one is done early.
export function WorkoutSheet({ slot, nextName, onStart, onMarkDone, onSkip, onSwap, onUndo, onSee, onClose }) {
  const pick = (action) => () => {
    onClose();
    action(slot);
  };
  return (
    <Modal title={slotName(slot)} onClose={onClose} align="bottom" width={480}>
      <p className="program-sheet-sub">{slotText(slot)} of {slot.of}</p>
      <div className="routine-menu" role="group" aria-label={`Options for ${slotName(slot)}`}>
        {onStart && !slot.state && <MenuRow label="Start now" hint={nextName && `${nextName} stays next.`} onClick={pick(onStart)} />}
        {!slot.state && (
          <>
            <MenuRow label="Mark as done" hint="You did it somewhere else." onClick={pick(onMarkDone)} />
            <MenuRow label="Skip it" hint="Moves on without it. You can undo this." onClick={pick(onSkip)} />
            {onSwap && <MenuRow label="Swap for another routine" hint="This time, or every time it comes up." onClick={() => onSwap(slot)} />}
          </>
        )}
        {slot.state && (
          <MenuRow label="Undo skip" hint="Puts it back in the week." onClick={pick(onUndo)} />
        )}
        <MenuRow label="See the routine" onClick={pick(onSee)} />
      </div>
    </Modal>
  );
}

// Another routine in place of this workout: which one, then for how long. `onEvery` is left out where the program
// is somebody else's to change. `weekTargets`: a week has its own targets for this routine, which are for its
// exercises and can't go to another's. `sharedBy`: whose program it is besides (programWords.js#sharedNames).
// `choices`: routineChoices.js, without this one.
export function SwapSheet({ slot, choices, weekTargets = false, sharedBy = [], onOnce, onEvery, onClose }) {
  const [routine, setRoutine] = useState(null);
  const { name } = slot.workout;
  if (!routine) {
    return (
      <Modal title={`Swap ${name}`} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
        <RoutinePickList choices={choices} onSelect={setRoutine} />
      </Modal>
    );
  }
  const pick = (action) => () => {
    onClose();
    action(routine);
  };
  return (
    <Modal title={routine.name} onClose={onClose} align="bottom" width={480}>
      <p className="program-sheet-sub">Instead of {name}</p>
      <div className="routine-menu" role="group" aria-label={`Use ${routine.name} instead`}>
        <MenuRow label="Just this time" hint="Starts it now, and counts it here." onClick={pick(onOnce)} />
        {onEvery && (
          <OfflineDisabledWrap message="Changing a program needs a connection.">
            <MenuRow
              label="Every time it comes up"
              hint={`Changes the program${sharedBy.length > 0 ? ` for ${namesText(sharedBy)}` : ''}. What you’ve done stays as it was.${weekTargets ? ` Targets set for one week of ${name} are removed.` : ''}`}
              onClick={pick(onEvery)}
            />
          </OfflineDisabledWrap>
        )}
      </div>
    </Modal>
  );
}

// Everything about the whole program, in one place. `plan` only while they are doing it; onEdit and onDelete only
// for whoever may change it, onShare for whoever it is to share.
export function ProgramMenuSheet({ program, plan, remindedAt, onDays, onRepeat, onGoTo, onStartOver, onStop, onAddSomeone, onShare, onCover, onEdit, onDuplicate, onDelete, onClose }) {
  const pick = (action) => () => {
    onClose();
    action();
  };
  const week = plan?.current;
  return (
    <Modal title={program.name} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label={`Options for ${program.name}`}>
        {plan && (
          <OfflineDisabledWrap message="Training days need a connection.">
            <MenuRow icon={IconCalendar} label="Training days" hint={trainingDaysHint(program.mine.trainingDays, remindedAt)} onClick={pick(onDays)} />
          </OfflineDisabledWrap>
        )}
        {week && week.slots.some((s) => s.state) && (
          <MenuRow icon={IconRepeat} label={`Repeat week ${week.number}`} hint="Starts it again from workout 1." onClick={pick(onRepeat)} />
        )}
        {plan?.weeks.length > 1 && <MenuRow icon={IconArrowRight} label="Go to another week" hint="Back or ahead." onClick={pick(onGoTo)} />}
        {plan && <MenuRow icon={IconSkipBack} label="Start over" hint="Your workouts stay in History." onClick={pick(onStartOver)} />}
        {onAddSomeone && (
          <OfflineDisabledWrap message="Starting a program needs a connection.">
            <MenuRow icon={IconUsers} label="Add someone" hint="They start at the beginning. Your place stays." onClick={pick(onAddSomeone)} />
          </OfflineDisabledWrap>
        )}
        {onShare && (
          <OfflineDisabledWrap message="Sharing a program needs a connection.">
            <MenuRow icon={program.shareCode ? IconLink : IconShare} label={program.shareCode ? 'Share link' : 'Share'} hint="Anyone with the link can add their own copy." onClick={pick(onShare)} />
          </OfflineDisabledWrap>
        )}
        {onEdit && (
          <OfflineDisabledWrap message="Editing a program needs a connection.">
            <MenuRow icon={IconPencil} label="Edit program" hint="Its weeks, routines and name." onClick={pick(onEdit)} />
          </OfflineDisabledWrap>
        )}
        {onDuplicate && (
          <OfflineDisabledWrap message="Duplicating a program needs a connection.">
            <MenuRow icon={IconCopy} label="Duplicate" hint="A second one to change, with nothing done yet." onClick={pick(onDuplicate)} />
          </OfflineDisabledWrap>
        )}
        {onCover && canChooseCover() && (
          <OfflineDisabledWrap message="Changing a cover photo needs a connection.">
            <MenuRow icon={IconImage} label="Cover photo" hint={COVER_HINT} onClick={pick(onCover)} />
          </OfflineDisabledWrap>
        )}
        {plan && (
          <OfflineDisabledWrap message="Stopping a program needs a connection.">
            <MenuRow icon={IconStop} label="Stop this program" hint="It keeps your place if you come back." onClick={pick(onStop)} />
          </OfflineDisabledWrap>
        )}
        {onDelete && (
          <OfflineDisabledWrap message="Deleting a program needs a connection.">
            <MenuRow icon={IconTrash} label="Delete program" danger onClick={pick(onDelete)} />
          </OfflineDisabledWrap>
        )}
      </div>
    </Modal>
  );
}

// `current`: the week they are on, or the one picked.
export function WeekSheet({ title, plan, current, onPick, onClose }) {
  return (
    <Modal title={title} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label={title}>
        {plan.weeks.map((week) => (
          <MenuRow
            key={week.number}
            label={`Week ${week.number}`}
            hint={weekLine(week)}
            checked={week.number === current}
            onClick={() => onPick(week)}
          />
        ))}
      </div>
    </Modal>
  );
}

// Training days, and what they mean for when it ends. `left`: workouts still to do. `reminder`: when this device says
// so on each of them ('HH:MM'), or null.
export function TrainingDaysSheet({ name, program, left, initial, reminder = null, onSave, onClose }) {
  const [days, setDays] = useState(initial ?? 0);
  const [remindAt, setRemindAt] = useState(reminder);
  const perWeek = Math.round(program.workouts.length / Math.max(1, weeksIn(program)));
  const first = nextDay({ ...program, mine: { entries: program.mine?.entries ?? [], trainingDays: days } });
  const meaning = first && daysMeaning(days, left, perWeek, first);
  return (
    <Modal title={name ? `${name}’s training days` : 'Training days'} onClose={onClose} align="bottom" width={480}>
      <p className="program-sheet-sub">Miss one and the workout moves to your next day.</p>
      <div className="program-days" role="group" aria-label="Training days">
        {WEEKDAYS.map((day) => (
          <button
            key={day.bit}
            type="button"
            className="program-day pressable"
            aria-pressed={(days & day.bit) !== 0}
            aria-label={day.name}
            onClick={() => setDays((d) => d ^ day.bit)}
          >
            {day.letter}
          </button>
        ))}
      </div>
      <div className="program-meaning" aria-live="polite">
        {meaning ? (
          <>
            <strong>{meaning.lead}</strong>
            <span>{meaning.rest}</span>
          </>
        ) : (
          <>
            <strong>No set days</strong>
            <span>The next workout waits until you’re ready.</span>
          </>
        )}
      </div>
      {hasReminders() && days > 0 && <RemindMe time={remindAt} onChange={setRemindAt} />}
      <Button variant="primary" size="lg" fullWidth onClick={() => onSave(days, remindAt)}>
        Done
      </Button>
    </Modal>
  );
}

// Who, from where, and on which days: one sheet with everything already answered. `doing` names the program each
// person is doing now, which this one stops (keeping their place). `inThis`: who is
// in this very program already. They can't be picked, since starting it would put them back at its beginning; with the
// person on screen among them it is for adding somebody. Each with why, in words (StartFor.jsx). `reminder` goes back only if the days were opened.
// `each`: what one of them is called ("client"), where they can't see each other and each gets their own copy (Nate,
// 2027-01-01); null where it is the one program for everybody. `carryOn`: who stopped it partway, with the words for
// where; they go on from there unless a week is picked here. `reading`: whose list isn't read yet.
export function StartProgramSheet({ program, people, activePersonId, selfPersonId = null, doing, inThis, carryOn = new Map(), reading = new Set(), reminder = null, each = null, onStart, onClose }) {
  const adding = inThis?.has(activePersonId) === true;
  // From the page of somebody it can't be started for: an assistant on the trainer's. Never ticked by
  // itself: the assistant, when they are the only one left.
  const forOthers = !people.some((p) => p.id === activePersonId);
  const free = people.filter((p) => !inThis?.has(p.id));
  const onlyOne = free.length === 1 && !(forOthers && free[0].id === selfPersonId) ? free[0] : null;
  const [picked, setPicked] = useState(() => new Set(!adding && !forOthers ? [activePersonId] : onlyOne ? [onlyOne.id] : []));
  const [week, setWeek] = useState(null);
  const [days, setDays] = useState(adding || forOthers ? null : (program.mine?.trainingDays ?? null)); // started again, it is on the days it was
  const [remindAt, setRemindAt] = useState(undefined);
  const [asking, setAsking] = useState(null); // 'week' | 'days'
  const [letThemKnow, setLetThemKnow] = useState(true);
  const hintId = useId();
  const asksWho = people.length > 1 || forOthers;
  const plan = planOf({ ...program, mine: null });
  const at = week ?? plan.weeks[0];
  const chosen = people.filter((p) => picked.has(p.id) && !inThis?.has(p.id));
  const goesOn = (id) => week === null && carryOn.has(id);
  const carryingOn = chosen.filter((p) => goesOn(p.id)).map((p) => p.id);
  const canBeTold = useCanBeTold(chosen.map((p) => p.id));

  if (asking === 'week') {
    return (
      <WeekSheet
        title="Start at"
        plan={plan}
        current={at.number}
        onPick={(w) => {
          setWeek(w);
          setAsking(null);
        }}
        onClose={() => setAsking(null)}
      />
    );
  }
  if (asking === 'days') {
    const left = plan.weeks.filter((w) => w.number >= at.number).reduce((n, w) => n + w.slots.length, 0);
    return (
      <TrainingDaysSheet
        program={{ ...program, mine: null }}
        left={left}
        initial={days}
        reminder={remindAt === undefined ? reminder : remindAt}
        onSave={(d, at) => {
          setDays(d || null);
          setRemindAt(at);
          setAsking(null);
        }}
        onClose={() => setAsking(null)}
      />
    );
  }

  const toggle = (id) =>
    setPicked((held) => {
      const next = new Set(held);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const givesIt = chosen.some((p) => p.id !== activePersonId);
  return (
    // The first thing that takes the focus is a tick, which would be scrolled to and leave the question out of sight.
    <Modal title={adding ? 'Add someone' : `Start ${program.name}`} onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      {asksWho && <p className="program-sheet-sub">Who&rsquo;s doing this?</p>}
      {asksWho && (
        <div className="program-people" role="group" aria-label="People starting this program">
          {people.map((p) => (
            <label key={p.id} className="who-picker-person pressable">
              <input
                type="checkbox"
                className="pick-circle"
                checked={picked.has(p.id) || inThis?.has(p.id) === true}
                disabled={inThis?.has(p.id)}
                onChange={() => toggle(p.id)}
                aria-label={p.name}
                aria-describedby={doing[p.id] || inThis?.has(p.id) || goesOn(p.id) ? `${hintId}-${p.id}` : undefined}
              />
              <PersonCircle personId={p.id} size={30} />
              <span>
                {p.name}
                {(doing[p.id] || inThis?.has(p.id) || goesOn(p.id)) && (
                  <span id={`${hintId}-${p.id}`} className="who-picker-hint">
                    {inThis?.get(p.id) ?? [goesOn(p.id) && carryOn.get(p.id), doing[p.id] && `This stops ${doing[p.id]}. It keeps their place.`].filter(Boolean).join(' ')}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      )}
      {!asksWho && doing[people[0].id] && (
        <p className="program-sheet-sub">This stops {doing[people[0].id]}. It keeps your place.</p>
      )}
      {givesIt && each && <p className="program-copy-note">Each {each} gets their own copy and can’t see the others. Your sets and reps go along. Your weights don’t.</p>}
      {givesIt && !each && !program.family && <p className="program-copy-note">It goes on everybody’s Programs list.</p>}
      {program.mine?.entries.length > 0 && picked.has(activePersonId) && !adding && (
        <p className="program-copy-note">You start again from week {at.number}. Your workouts stay in History.</p>
      )}
      <div className="program-choices">
        <Choice label="Start at" value={carryingOn.length > 0 && carryingOn.length === chosen.length ? 'Where they stopped' : `Week ${at.number}`} onClick={() => setAsking('week')} />
        <Choice label="Training days" hint={each && chosen.length > 1 ? 'Optional. The same days for everyone ticked.' : 'Optional'} value={trainingDaysText(days) ?? 'Not\u00a0set'} onClick={() => setAsking('days')} />
      </div>
      {canBeTold && <LetThemKnow checked={letThemKnow} onChange={setLetThemKnow} />}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        disabled={chosen.length === 0 || chosen.some((p) => reading.has(p.id))}
        onClick={() => onStart({ personIds: chosen.map((p) => p.id), startAt: { lap: at.lap, week: at.week }, trainingDays: days, ...(carryingOn.length > 0 && { carryingOn }), reminder: remindAt, ...(canBeTold && { letThemKnow }) })}
      >
        Start program
      </Button>
    </Modal>
  );
}

function Choice({ label, hint, value, onClick }) {
  return (
    <button type="button" className="program-choice pressable" onClick={onClick}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className="program-choice-value">
        {value}
        <IconChevronRight size={16} />
      </span>
    </button>
  );
}
