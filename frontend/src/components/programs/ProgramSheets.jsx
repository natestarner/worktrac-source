import { useId, useState } from 'react';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import PersonCircle from '../shared/PersonCircle';
import { IconCheck, IconChevronRight } from '../shared/icons';
import { COVER_HINT, canChooseCover } from '../covers/coverMenu';
import { hasReminders } from '../../lib/native';
import { WEEKDAYS, nextDay, planOf, weeksIn } from '../../utils/programPlan';
import RemindMe from './RemindMe';
import RoutinePickList from './RoutinePickList';
import { daysMeaning, slotName, slotText, trainingDaysHint, trainingDaysText, weekLine } from '../../utils/programWords';

// A program's bottom sheets, in the routine menu's own rows (.routine-menu).

// `opens`: it goes to another page.
export function MenuRow({ label, hint, onClick, disabled, title, style, danger = false, checked = null, opens = false }) {
  return (
    <button
      type="button"
      className={`routine-menu-item pressable${danger ? ' routine-menu-item--danger' : ''}`}
      onClick={onClick}
      disabled={disabled}
      style={style}
      aria-current={checked ? 'true' : undefined}
    >
      <span className={checked ? 'program-menu-checked' : opens ? 'program-menu-opens' : undefined}>
        {label}
        {checked && <IconCheck size={18} />}
        {opens && <IconChevronRight size={18} />}
      </span>
      {(disabled && title ? title : hint) && <small>{disabled && title ? title : hint}</small>}
    </button>
  );
}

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
// exercises and can't go to another's. `choices`: routineChoices.js, without this one.
export function SwapSheet({ slot, choices, weekTargets = false, onOnce, onEvery, onClose }) {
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
              hint={`Changes the program. What you’ve done stays as it was.${weekTargets ? ` Targets set for one week of ${name} are removed.` : ''}`}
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
export function ProgramMenuSheet({ program, plan, remindedAt, onDays, onRepeat, onGoTo, onStartOver, onStop, onShare, onCover, onEdit, onDelete, onClose }) {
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
            <MenuRow label="Training days" hint={trainingDaysHint(program.mine.trainingDays, remindedAt)} onClick={pick(onDays)} />
          </OfflineDisabledWrap>
        )}
        {week && week.slots.some((s) => s.state) && (
          <MenuRow label={`Repeat week ${week.number}`} hint="Starts it again from workout 1." onClick={pick(onRepeat)} />
        )}
        {plan?.weeks.length > 1 && <MenuRow label="Go to another week" hint="Back or ahead." onClick={pick(onGoTo)} />}
        {plan && <MenuRow label="Start over" hint="Your workouts stay in History." onClick={pick(onStartOver)} />}
        {onShare && (
          <OfflineDisabledWrap message="Sharing a program needs a connection.">
            <MenuRow label={program.shareCode ? 'Share link' : 'Share'} hint="Anyone with the link can add their own copy." onClick={pick(onShare)} />
          </OfflineDisabledWrap>
        )}
        {onEdit && (
          <OfflineDisabledWrap message="Editing a program needs a connection.">
            <MenuRow label="Edit program" hint="Its weeks, routines and name." onClick={pick(onEdit)} />
          </OfflineDisabledWrap>
        )}
        {onCover && canChooseCover() && (
          <OfflineDisabledWrap message="Changing a cover photo needs a connection.">
            <MenuRow label="Cover photo" hint={COVER_HINT} onClick={pick(onCover)} />
          </OfflineDisabledWrap>
        )}
        {plan && (
          <OfflineDisabledWrap message="Stopping a program needs a connection.">
            <MenuRow label="Stop this program" hint="It keeps your place if you come back." onClick={pick(onStop)} />
          </OfflineDisabledWrap>
        )}
        {onDelete && (
          <OfflineDisabledWrap message="Deleting a program needs a connection.">
            <MenuRow label="Delete program" danger onClick={pick(onDelete)} />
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
// in this very program already. They can't be picked, since starting it would put them back at its beginning. `reminder` goes back only if the days were opened.
export function StartProgramSheet({ program, people, activePersonId, doing, inThis, reminder = null, onStart, onClose }) {
  const [picked, setPicked] = useState(() => new Set([activePersonId]));
  const [week, setWeek] = useState(null);
  const [days, setDays] = useState(null);
  const [remindAt, setRemindAt] = useState(undefined);
  const [asking, setAsking] = useState(null); // 'week' | 'days'
  const hintId = useId();
  const plan = planOf({ ...program, mine: null });
  const at = week ?? plan.weeks[0];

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
  const chosen = people.filter((p) => picked.has(p.id) && !inThis?.has(p.id));
  return (
    <Modal title={`Start ${program.name}`} onClose={onClose} align="bottom" width={480}>
      {people.length > 1 && <p className="program-sheet-sub">Who&rsquo;s doing this?</p>}
      {people.length > 1 && (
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
                aria-describedby={doing[p.id] || inThis?.has(p.id) ? `${hintId}-${p.id}` : undefined}
              />
              <PersonCircle personId={p.id} size={30} />
              <span>
                {p.name}
                {doing[p.id] && <span id={`${hintId}-${p.id}`} className="who-picker-hint">Doing {doing[p.id]} now. It keeps their place.</span>}
                {inThis?.has(p.id) && <span id={`${hintId}-${p.id}`} className="who-picker-hint">Doing this now</span>}
              </span>
            </label>
          ))}
        </div>
      )}
      {people.length === 1 && doing[people[0].id] && (
        <p className="program-sheet-sub">This stops {doing[people[0].id]}. It keeps your place.</p>
      )}
      <div className="program-choices">
        <Choice label="Start at" value={`Week ${at.number}`} onClick={() => setAsking('week')} />
        <Choice label="Training days" hint="Optional" value={trainingDaysText(days) ?? 'Not set'} onClick={() => setAsking('days')} />
      </div>
      <Button
        variant="primary"
        size="lg"
        fullWidth
        disabled={chosen.length === 0}
        onClick={() => onStart({ personIds: chosen.map((p) => p.id), startAt: { lap: at.lap, week: at.week }, trainingDays: days, reminder: remindAt })}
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
