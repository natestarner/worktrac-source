import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { dispatchDurableWrite, EDIT_SET_MUTATION_KEY } from '../../lib/queryClient';
import { numbersOf, patchPendingLogSetDisplay, patchSessionSets } from '../../lib/offlineSetEdits';
import { formatRestTime, MIN_HOLD_SECONDS } from '../../utils/datetime';
import {
  DISTANCE_MAX,
  defaultDistanceUnit,
  distanceLabel,
  formatDistanceNumber,
  formatPace,
  hasDistance,
  isImplausiblePace,
  stepDistance,
  styleForSet,
} from '../../utils/distance';
import { useStepperIncrements } from '../../hooks/useStepperIncrements';
import WeightRepsStepper from '../log/WeightRepsStepper';
import { FIELD_LIMITS, clampWeight } from '../../utils/fieldLimits';
import { leaveNumberBox } from '../../utils/typedNumber';
import DurationWheel from './DurationWheel';
import Modal from './Modal';
import { cancelButtonStyle } from './ConfirmDialog';
import Button from './Button';
import { emptyWeightHint } from '../../utils/exerciseEquipment';
import { isAssistedLoad, isBodyweightLoad, weightLabel } from '../../utils/exerciseLoad';

// exerciseId/sessionId are always taken from the caller's own context (ExerciseDetail already
// knows both) rather than read off `set` -- a synced set carries them too, but an offline-logged,
// not-yet-synced optimistic row never does, so this is the one code path that works for both.
// `onSaved` fires after the durable EDIT_SET is queued. The caller does the bookkeeping an edit
// implies -- notably re-arming the volume-celebration latch, since an edit can lower a record --
// because this modal is a leaf with no context of its own and should stay that way.
// `loadType` is the exercise's (its catalog row), so the weight field is named as on the Log screen:
// "Added (lb)" for a bodyweight exercise, "Weight (lb)" otherwise (1.5 test pass: it always said Weight).
// `distanceStyle` is a cardio exercise's (utils/distance.js#distanceStyleOf): its sets also have a
// distance to correct, add or take off, in the unit each was logged in (`distanceUnit` for one that has
// none yet, the unit the Log screen is on).
export default function EditSetModal({
  set,
  personId,
  exerciseId,
  exerciseName,
  sessionId,
  loadType,
  distanceStyle = null,
  distanceUnit: currentUnit = null,
  onClose,
  onSaved,
}) {
  // Via context (not the app singleton) so this finds/patches whichever client actually dispatched
  // the pending logSet mutation being edited -- the same client ExerciseDetail's useMutation used.
  const queryClient = useQueryClient();
  const [weight, setWeight] = useState(set.weight);
  const [reps, setReps] = useState(set.reps);
  // A hold is edited in seconds. Read off the SET, not the exercise: the set already records which
  // measure it was logged with, and it is the thing being corrected.
  const isDuration = set.durationSeconds != null;
  const [durationSeconds, setDurationSeconds] = useState(set.durationSeconds ?? 0);
  const [showWheel, setShowWheel] = useState(false);
  const takesDistance = isDuration && (distanceStyle != null || hasDistance(set));
  const style = styleForSet(set, distanceStyle);
  const distanceUnit = (hasDistance(set) ? set.distanceUnit : currentUnit) ?? defaultDistanceUnit(style, set.unit);
  const [distance, setDistance] = useState(hasDistance(set) ? Number(set.distance) : null);
  // The same per-person preference the log screen steps by, so correcting a set moves in the jumps
  // that person chose. Read off the PERSON rather than off set.unit, which is what this used to
  // branch on: a step size is not a weight, so it applies whatever unit the set was recorded in.
  const { weightIncrement: step, durationIncrement: DURATION_STEP } = useStepperIncrements(personId);
  // Exactly one measure, matching how the set was logged -- same rule as handleLogSet.
  const measure = isDuration ? { reps: 0, durationSeconds } : { reps, durationSeconds: null };
  // What the rows show, and what is sent. On the wire an emptied distance is 0, "take it off": left out,
  // it means "leave the set's own alone", which is what an app without this field needs it to mean.
  const shownDistance = takesDistance ? { distance, distanceUnit: distance == null ? null : distanceUnit } : {};
  const sentDistance = takesDistance ? { distance: distance ?? 0, distanceUnit } : {};
  // Save refuses a sub-minimum hold rather than quietly rounding it up. EditSetRequest declares
  // @Min(1) too, and this write is just as durable -- and so just as permanently discarded by a
  // 4xx -- as the original. Silently correcting a number you just chose is worse than refusing it,
  // because nothing on screen said 0:00 was out. BOTH duration controls here can reach 0:00 -- the
  // inline wheel by scrolling, the - button by stepping off the bottom -- so this is the single
  // floor they share, and it is deliberately the only one: neither control clamps on its own.
  const tooShort = isDuration && durationSeconds < MIN_HOLD_SECONDS;
  // The question Log set asks in a dialog, asked in place: a dialog here would be a modal over a modal.
  const pace = takesDistance ? formatPace({ distance, distanceUnit, durationSeconds }, style) : null;
  const tooFast = takesDistance && isImplausiblePace({ distance, distanceUnit, durationSeconds }, style);
  // A box emptied here asks for its number, as on the Log screen, and only added weight may be left empty.
  const [typing, setTyping] = useState({});
  const blank = (field, value) => typing[field] === 'empty' || (value == null && typing[field] == null);
  const mayBeEmpty = isBodyweightLoad(loadType);
  const needsWeight = !mayBeEmpty && blank('weight', weight);
  const weightHint = emptyWeightHint({ name: exerciseName, loadType });
  const needsReps = !isDuration && blank('reps', reps);

  function handleSave() {
    if (leaveNumberBox()) return;
    // Show the new values immediately (offline included, where the write settles only on
    // reconnect). Skipped when there's no session yet -- the very first set(s) of an offline
    // workout live only as mutation state, not in this cache (see pendingBeforeSession).
    if (sessionId) {
      patchSessionSets(queryClient, sessionId, exerciseId, (rows) =>
        rows.map((s) => (s.id === set.id ? { ...s, weight, ...measure, ...shownDistance } : s)),
      );
    }
    if (set.optimistic) {
      // Not yet synced -- the queued CREATE is deliberately left untouched (see offlineSetEdits.js
      // for why: no public API to edit or cancel an in-flight mutation, and re-dispatching it under
      // the same idempotency key risks the backend silently discarding the edit). Only the
      // pre-session display needs a direct patch; once a session exists patchSessionSets above
      // already covers it.
      patchPendingLogSetDisplay(queryClient, set.id, { weight, ...measure, ...shownDistance });
    }
    // Always a real, separate EDIT_SET write -- set.id is the tempId for an optimistic row
    // (resolved once its create syncs, see queryClient.js's requireResolvedSetId/setSetIdMapping)
    // or a real id for an already-synced one. Editing a pending set now behaves identically to
    // editing a synced set in every connectivity mode. Dispatched against the same context
    // `queryClient` used above (not the app-singleton-only enqueueOutboxWrite) so it lands in the
    // exact mutation cache holding the matching pending create.
    dispatchDurableWrite(queryClient, EDIT_SET_MUTATION_KEY, { setId: set.id, weight, ...measure, ...sentDistance, before: numbersOf(set), personId, sessionId, exerciseId, exerciseName });
    onSaved();
  }

  const weightStepper = (
    <WeightRepsStepper
      label={weightLabel(loadType, set.unit || 'lb')}
      value={weight}
      size="sm"
      onDec={() => setWeight(Math.max(0, Math.round(((weight ?? set.weight) - step) * 100) / 100))}
      onInc={() => setWeight(clampWeight(Math.round(((weight ?? set.weight) + step) * 100) / 100))}
      // Clamped like the - button is: a typed "-50" parses to -50, and EditSetRequest answers a
      // negative weight with a 400 -- terminal for a durable write, so the edit would be
      // discarded rather than corrected.
      onChange={(next) => setWeight(next != null ? clampWeight(next) : mayBeEmpty ? 0 : null)}
      onTypingChange={(state) => setTyping((now) => ({ ...now, weight: state }))}
      highlight={needsWeight}
      atMin={weight != null && weight <= 0}
      max={FIELD_LIMITS.maxWeight}
    />
  );

  return (
    // initialFocus="dialog": landing on the first control put the focus on Weight's "-" (1.5 test
    // pass), and a text field there would raise the phone keyboard over the numbers being checked.
    // Same landing spot as Customize; Tab reaches every control from it.
    <Modal width={320} onClose={onClose} title="Edit set" initialFocus="dialog">
      {/* Cardio reads distance, time, then any added weight, the order the Log screen has them in. */}
      {takesDistance ? (
        <WeightRepsStepper
          label={distanceLabel(distanceUnit)}
          value={distance}
          displayValue={distance == null ? undefined : formatDistanceNumber(distance)}
          typedValue={distance ?? ''}
          size="sm"
          onDec={() => setDistance(stepDistance(distance, distanceUnit, -1))}
          onInc={() => setDistance(stepDistance(distance, distanceUnit, 1))}
          onChange={(next) => setDistance(next > 0 ? next : null)}
          atMin={distance == null}
          max={DISTANCE_MAX[distanceUnit]}
        />
      ) : (
        weightStepper
      )}
      {isDuration ? (
        <>
          {/* Stepping off the bottom goes to 0:00 rather than parking on 0:01 -- the same rule the
              log screen's - button follows. A minimum left sitting in the field reads as a
              deliberate one-second hold, and it gives the last press of - nothing to do.

              What 0:00 MEANS still differs between the two screens, and that difference is the
              real exception here, not the clamp: on the log screen it is "no duration chosen",
              renders as an em dash, and Log set carries on with the default. An already-logged set
              has no such blank to fall back to, so here 0:00 is simply not a saveable set and
              `tooShort` disables Save. That is not a new dead end -- this modal's own inline wheel
              could already be scrolled to 0:00, and the - button reaching the same value is what
              makes the two agree. Recovering is one press of + or one pick on the wheel. */}
          <WeightRepsStepper
            label="Time"
            value={durationSeconds}
            displayValue={formatRestTime(durationSeconds)}
            size="sm"
            onPick={() => setShowWheel((open) => !open)}
            onDec={() => setDurationSeconds(Math.max(0, durationSeconds - DURATION_STEP))}
            onInc={() => setDurationSeconds(durationSeconds + DURATION_STEP)}
            // Unlike the log screen's Time, this one really does clamp -- 0:00 is its bottom and
            // Save refuses it -- so the dim and the hold floor are the same answer here.
            atMin={durationSeconds <= 0}
          />
          {/* Inline, not the bottom sheet the log screen opens. A sheet here would be a modal over
              a modal: two scrims, two focus traps, and an Escape whose target you have to guess.
              Same wheel, revealed in place under the value it belongs to -- which is also why the
              value acts as a toggle rather than a one-way open.

              It writes straight to local state with no Done of its own, because this modal already
              has the pair: Cancel discards every edit in it, Save commits them. That is the same
              draft-until-committed shape DurationPickerSheet gives the log screen, so the floor
              lands in the same place -- on `measure` below, not on the wheel. */}
          {showWheel && (
            <DurationWheel
              className="duration-wheel-inline"
              valueSeconds={durationSeconds}
              onChange={setDurationSeconds}
              hours={takesDistance}
            />
          )}
        </>
      ) : (
        <WeightRepsStepper
          label="Reps"
          value={reps}
          size="sm"
          onDec={() => setReps(Math.max(0, (reps ?? set.reps) - 1))}
          onInc={() => setReps((reps ?? set.reps) + 1)}
          onChange={(next) => setReps(next == null ? null : Math.max(0, next))}
          onTypingChange={(state) => setTyping((now) => ({ ...now, reps: state }))}
          highlight={needsReps}
          atMin={reps != null && reps <= 0}
          whole
          max={FIELD_LIMITS.maxReps}
        />
      )}
      {takesDistance && weightStepper}
      {takesDistance && (
        <p className="edit-set-pace" aria-live="polite">
          {tooFast
            ? `${pace} looks too fast. Check the distance and the time.`
            : (pace ?? 'Leave distance empty to keep just the time')}
        </p>
      )}
      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button onClick={onClose} style={cancelButtonStyle}>
          Cancel
        </button>
        <Button
          onClick={handleSave}
          disabled={tooShort || needsWeight || needsReps}
          style={{ flex: 1, padding: 14, background: 'var(--color-accent-strong)', color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
        >
          {needsWeight ? (isAssistedLoad(loadType) ? 'Enter the help' : 'Enter a weight') : needsReps ? 'Enter reps' : tooFast ? 'Save anyway' : 'Save'}
        </Button>
      </div>
      {needsWeight && weightHint && <p className="first-set-weight-hint">{weightHint}</p>}
    </Modal>
  );
}
