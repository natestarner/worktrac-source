import { useId, useMemo, useState } from 'react';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import PersonCircle from '../shared/PersonCircle';
import { useMediaQuery } from '../../hooks/useMediaQuery';

// "Who's doing this?" (phase 2b of the timed and family routines plan): the question a FAMILY
// routine asks when it starts. One row per person this login can log for, each a tick; whoever
// did the routine last time with the person starting it is ticked (just the starter the first time),
// so a regular group is one tap. Start starts it for everyone ticked, each with their own routine
// card, position and pills (AppStateContext's START_ROUTINE_TOGETHER). The X and Escape start
// nothing.
//
// Starting writes nothing to the server, so the sheet is the same in every connectivity mode: the
// people come from the auth snapshot, last time's group from the cached Routines list.
//
// A person already partway through a routine is said so under their name, because starting this for
// them ends that one (its run is ended by AppStateProvider's watcher, like any routine replaced).
//
// On a routine that plays in the player, someone with a login of their own (`hasOwnLogin`, from /me,
// so it shows offline too) says "Can follow on their own phone": started together, they are invited
// to (phase 6, RoutineGroupService#invite, the same rule). Duet, Dec 16/17: Nate, Max and Lily looked
// the same, though only Max would get the invite. Static, never tied to the ticks, so nothing moves.
//
// "Everyone" first in the list ticks or clears them all (Nate, 2026-12-26). It is the rows' own state read
// back, never a choice of its own: a dash while only some are ticked, and a tap then ticks the rest.
//
// The same compact/regular split as the routine's end sheet: a bottom sheet on a phone, a dialog
// wider up.
const SHEET_MAX_WIDTH = 420;
const DIALOG_WIDTH = 380;

// From three people up: with two, ticking the other one is already a single tap.
const EVERYONE_FROM = 3;
const EVERYONE_CIRCLES = 3;

/**
 * @param routine      the family routine being started
 * @param people       the people this login can log for, in household order
 * @param initial      the person ids ticked to begin with
 * @param busyWith     { [personId]: { routineId, routineName } } -- who is partway through a routine
 * @param hasDone      (personId) => they have already done this workout of their program
 * @param followsOnOwnPhone the routine plays in the player, where someone with a login can follow
 * @param activePersonId the person holding the device
 * @param savesIt      the routine isn't theirs yet: starting it saves it, so the sheet says where
 * @param onStart      called with the ticked ids, in household order
 * @param onClose      closes without starting
 */
export default function WhoIsDoingThisSheet({
  routine,
  people,
  initial,
  busyWith,
  hasDone = () => false,
  followsOnOwnPhone = false,
  activePersonId,
  savesIt = false,
  onStart,
  onClose,
}) {
  const compact = useMediaQuery('(max-width: 599px)');
  // Last time's group follows `initial` until somebody ticks or unticks a box: the routine's list can
  // refresh while the sheet is open (opened straight after a reload, on the copy restored from the
  // device), and a choice made by hand is never replaced.
  const initialKey = initial.map(String).join(',');
  const fromInitial = useMemo(() => new Set(initialKey ? initialKey.split(',') : []), [initialKey]);
  const [chosenByHand, setChosenByHand] = useState(null);
  const ticked = chosenByHand ?? fromInitial;
  const hintIdBase = useId();

  function toggle(personId) {
    setChosenByHand((current) => {
      const next = new Set(current ?? fromInitial);
      const key = String(personId);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const chosen = people.filter((p) => ticked.has(String(p.id)));
  const all = chosen.length === people.length;
  const label = startLabel(chosen, activePersonId);

  return (
    <Modal
      title="Who's doing this?"
      onClose={onClose}
      align={compact ? 'bottom' : 'center'}
      width={compact ? SHEET_MAX_WIDTH : DIALOG_WIDTH}
    >
      <p style={{ margin: '0 0 var(--space-3)', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
        {routine.name} starts for everyone ticked.{!followsOnOwnPhone && ' Each person logs their own sets.'}
        {savesIt && ` Saved to ${chosen.length === 1 ? `${chosen[0].name}’s` : 'everyone’s'} routines.`}
      </p>
      <div
        role="group"
        aria-label="People doing this routine"
        className="who-picker-list"
      >
        {people.length >= EVERYONE_FROM && (
          <label className="who-picker-person pressable">
            <input
              type="checkbox"
              className="pick-circle"
              checked={all}
              ref={(box) => {
                if (box) box.indeterminate = !all && chosen.length > 0; // there is no attribute for it
              }}
              onChange={() => setChosenByHand(new Set(all ? [] : people.map((p) => String(p.id))))}
              aria-label="Everyone"
              aria-describedby={`${hintIdBase}-everyone`}
            />
            <span className="who-picker-stack">
              {people.slice(0, EVERYONE_CIRCLES).map((p) => (
                <PersonCircle key={p.id} personId={p.id} size={30} />
              ))}
            </span>
            <span>
              Everyone
              <span id={`${hintIdBase}-everyone`} className="who-picker-hint">
                All {people.length} people
              </span>
            </span>
          </label>
        )}
        {people.map((p) => {
          const busy = busyHint(busyWith?.[p.id] ?? busyWith?.[String(p.id)], routine);
          const follows = followsOnOwnPhone && p.hasOwnLogin ? OWN_PHONE_HINT : null;
          const done = hasDone(p.id) && DONE_HINT;
          const hint = follows || busy || done;
          const hintId = `${hintIdBase}-${p.id}`;
          return (
            <label key={p.id} className="who-picker-person pressable">
              {/* Named by the person alone, so the hint under a name never changes what its box is called. */}
              <input
                type="checkbox"
                className="pick-circle"
                checked={ticked.has(String(p.id))}
                onChange={() => toggle(p.id)}
                aria-label={p.name}
                aria-describedby={hint ? hintId : undefined}
              />
              <PersonCircle personId={p.id} size={30} />
              <span>
                {p.name}
                {hint && (
                  <span id={hintId}>
                    {follows && <span className="who-picker-hint">{follows}</span>}
                    {done && <span className="who-picker-hint">{done}</span>}
                    {busy && <span className="who-picker-hint">{busy}</span>}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {/* Disabled with nobody ticked, rather than an error after the tap (CopyRoutineModal's reason). */}
      <div className="when-foot">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          disabled={chosen.length === 0}
          onClick={() => onStart(chosen.map((p) => p.id))}
        >
          {label}
        </Button>
      </div>
    </Modal>
  );
}

export const OWN_PHONE_HINT = 'Can follow on their own phone.';
const DONE_HINT = 'Already done. It won’t count again.'; // (Nate, 2027-01-01)

// "Start" for the person holding the device alone, "Start for Max" for one other person,
// "Start for 3" for a group.
export function startLabel(chosen, activePersonId) {
  if (chosen.length === 0) return 'Start';
  if (chosen.length === 1) {
    return String(chosen[0].id) === String(activePersonId) ? 'Start' : `Start for ${chosen[0].name}`;
  }
  return `Start for ${chosen.length}`;
}

// What starting this does to a person already partway through a routine, or null.
export function busyHint(busy, routine) {
  if (!busy) return null;
  if (String(busy.routineId) === String(routine.id)) return 'Partway through this one. Starting begins it again.';
  return busy.routineName ? `In ${busy.routineName} now. Starting ends it.` : 'In a routine now. Starting ends it.';
}
