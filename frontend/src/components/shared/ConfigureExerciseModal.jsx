import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import SectionLabel from './SectionLabel';
import { addCustomField, updateCustomField, removeCustomField, setExercisePlates, setExerciseTags, updateExercise, updateExerciseLoadType, updateExerciseMuscles, updateExercisePicture } from '../../api/exercises';
import { EXERCISE_KIND_OPTIONS, fieldsForKind, kindOf } from '../../utils/exerciseLoad';
import MusclePicker from '../exercise/MusclePicker';
import ExercisePicturePicker from '../exercise/ExercisePicturePicker';
import PictureField from '../exercise/PictureField';
import { usePicturePicking } from '../exercise/usePicturePicking';
import { useExercises } from '../../hooks/useExercises';
import SegmentedToggle from './SegmentedToggle';
import Switch from './Switch';
import { DISTANCE_UNIT_OPTIONS } from '../../utils/distance';
import { useAuth } from '../../context/AuthContext';
import WeightRepsStepper from '../log/WeightRepsStepper';
import HouseholdPlates from '../settings/HouseholdPlates';
import { BAR_STEP, barWeightFor, canLoadPlates, householdPairs, isMachine, showsPlates, usualBarWeight } from '../../utils/plates';
import { setPersistentNote } from '../../api/notes';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import Modal from './Modal';
import OfflineNotice from './OfflineNotice';
import { IconChevronRight } from './icons';
import { cancelButtonStyle } from './ConfirmDialog';
import Button from './Button';
import { FIELD_LIMITS } from '../../utils/fieldLimits';

// One place to personalize an exercise: rename/delete (your own exercises only), which of the
// account's tags are applied to it (for this person), and the custom setup fields they've added.
// Setting a field's *value* still happens by tapping its pill on the exercise screen -- this
// modal is about structure, not values. Preloaded exercises are shared and immutable, so they
// show a "Preloaded exercise" badge and no rename/delete.
//
// ── WHO MAY RENAME IS NOT "IS IT GLOBAL" ──────────────────────────────────────────────────────
// `isGlobal` means "preloaded across every account", NOT "created by this login". Reading it as
// the latter badged every household exercise "Created by you" to everyone who opened it, and
// offered a rename field on rows the server refuses (403 on blur, since the field auto-saves).
// The answer now rides on the DTO: `createdByYou` names the creator, `renamable` is the server's
// own precomputed "would PUT /api/exercises/{id} succeed for me right now" -- the same shape
// TagDto.deletable has. See member-access.md's "a control the server will refuse must not be
// offered".
export default function ConfigureExerciseModal({
  exercise,
  personId,
  exerciseId,
  allTags = [],
  appliedTagNames = [],
  customFields,
  onClose,
  onFieldsChanged,
  onTagsChanged,
  onExerciseChanged,
  onRequestDelete,
  // { primary, secondary } -- the exercise's catalog-row muscles (ExerciseDetail passes its own).
  muscles = { primary: [], secondary: [] },
  onMusclesSaved,
  // 'external' | 'bodyweight' from the exercise's CATALOG row (the person's picker row carries none),
  // and the callback that writes the server's answer back into the cached catalog.
  loadType = 'external',
  onLoadTypeSaved,
  // The catalog row's picture key, and the same kind of callback.
  imageKey = null,
  onPictureSaved,
  // Cardio with a distance (utils/distance.js), or null for every other exercise:
  // { unit, onUnitChange, addedWeight, onAddedWeightChange }. `unit` is null where there is no choice (a
  // rower is always in meters). Both are how the next set is logged, not something saved about the
  // exercise: they change this screen's own numbers, so unlike everything else here they work offline.
  distance = null,
}) {
  const { isMember, isOwner, ownerName } = useAccountAccess();
  const { account } = useAuth();
  const isHousehold = !!exercise && !exercise.isGlobal;
  // Chrome only, and it MUST fail open. `renamable` is undefined on a DTO cached before this field
  // existed (resilience.md axis D), and `isMember` is false on a v1 auth snapshot -- both have to
  // land on "offer it and let the server refuse", never on locking somebody out of renaming their
  // own exercise. ExerciseService.update is still the authority, and its 403/409 still explains
  // itself through showServerMessage below. `!== false` rather than `=== true` is the whole point.
  const canRename = isHousehold && exercise.renamable !== false;
  const mine = exercise?.createdByYou === true;
  // isGlobal is tested FIRST: a global row carries createdByYou:false and createdByName:null, so
  // any other ordering drops it into the neutral fallback.
  const badgeText = exercise?.isGlobal
    ? 'Preloaded exercise'
    : mine
      ? 'Created by you'
      : exercise?.createdByName
        ? `Created by ${exercise.createdByName}`
        : 'Household exercise';
  // Two reasons `renamable` can be false, pointing at two different people. Deliberately the app's
  // own copy rather than a `renameBlockedReason` string on the DTO -- prose would land in every
  // persisted cache entry, the argument RoutineDto.sortOrder already makes. The second sentence
  // carries forward SharedResourceMessages.inUse's remedy, which hiding the control would
  // otherwise discard, and degrades to "the account owner" the same way it does.
  const renameHint = mine
    ? `Other people have already logged this, so only ${ownerName || 'the account owner'} can rename it now. You can add your own exercise instead.`
    : `Only ${exercise?.createdByName || 'the person who added it'} or the account owner can rename this exercise.`;
  const [name, setName] = useState(exercise?.name || '');
  const [note, setNote] = useState(exercise?.note || '');
  // Why the typed name can't be saved, said under it: a toast is behind this dialog (Duet, 2026-12-25).
  const [nameProblem, setNameProblem] = useState(null);
  const [newFieldName, setNewFieldName] = useState('');
  const [newTagName, setNewTagName] = useState('');
  // "Up to 50 tags" after a tag was refused at FIELD_LIMITS.maxTagsPerExercise; cleared by the next
  // change to the tags or the typed name.
  const [tagLimitHit, setTagLimitHit] = useState(false);
  const [busy, setBusy] = useState(false);
  // Closing with an edited name or standing note waits for that save (`closing`), and stays open
  // if it fails (`unsavedText`) -- see handleClose.
  const [closing, setClosing] = useState(false);
  const [unsavedText, setUnsavedText] = useState(false);
  // Unsaved muscle edits, or null while the picker shows what is saved.
  const [musclesDraft, setMusclesDraft] = useState(null);
  // Who may change an exercise's muscles: whoever added it, or the account owner -- rename's rule
  // without its "nobody else is using it" part (muscles relabel nobody's history). Fails OPEN like
  // canRename above: an older cached DTO lacks createdByYou, and the server is the authority.
  const canEditMuscles = isHousehold && (exercise.createdByYou !== false || !isMember);
  const shownMuscles = musclesDraft ?? muscles;
  // Weight & reps <-> Bodyweight, for the same people and exercises as muscles. Never Time: an
  // exercise's measure is fixed once sets exist (Exercise.trackingType has no setter), so a timed
  // exercise shows no choice here at all. Saved the moment it is tapped, like a toggle.
  const canEditLoadType = canEditMuscles && exercise?.trackingType !== 'duration';
  const [shownKind, setShownKind] = useState(() => kindOf({ trackingType: exercise?.trackingType, loadType }));
  // The picture, for the same people and exercises as muscles, saved the moment it is chosen.
  const canEditPicture = canEditMuscles;
  const [shownPicture, setShownPicture] = useState(imageKey);
  // The plate drawing in How-to (utils/plates.js), where plates can go on this at all: a switch saved on
  // tap, and the bar's weight, saved on closing like the note. Per person: a 15 lb bar is one person's.
  const unit = account?.defaultUnit || 'lb';
  const plateExercise = { ...exercise, loadType };
  const canPlate = canLoadPlates(plateExercise);
  const machine = isMachine(plateExercise);
  const [platesOn, setPlatesOn] = useState(() => canPlate && showsPlates(plateExercise));
  const savedBar = barWeightFor(plateExercise, unit);
  const [bar, setBar] = useState(savedBar);
  const [choosingPlates, setChoosingPlates] = useState(false);
  const { exercises: catalog } = useExercises();
  const { picking, rowRef, openPicker, closePicker } = usePicturePicking();
  // Back from the household's plates, on the row that opened them.
  const platesRowRef = useRef(null);
  const closePlates = () => {
    flushSync(() => setChoosingPlates(false));
    platesRowRef.current?.focus();
  };
  // `busy` stays the source of truth for `locked` because it also covers the non-write work these
  // handlers do (onExerciseChanged/onTagsChanged refetches). useGatedMutation adds the error path
  // every one of these handlers was missing -- each had try/finally with no catch, so a failed
  // rename or tag change just stopped, silently, looking exactly like a successful one.
  const { online, run } = useGatedMutation({ errorMessage: "That didn't save. Try again." });
  const locked = busy || !online;

  // True once saved, so closing knows it may go (a failed or refused save resolves undefined).
  async function saveName() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === exercise.name) return true;
    setNameProblem(null);
    setBusy(true);
    try {
      await updateExercise(exercise.id, { name: trimmed });
      if (onExerciseChanged) await onExerciseChanged();
      return true;
    } finally {
      setBusy(false);
    }
  }

  // Muscles worked, for the household's own exercises (library ones are described by the app).
  // A gated write: it replaces the set on the server, then hands the server's row to
  // onMusclesSaved, which writes it into the cached catalog so the strip and the About sheet update
  // without a round trip. No `busy` check: the Update button is already disabled while locked, and
  // closing must not skip the save just because another save is in flight.
  async function saveMuscles() {
    if (!musclesDraft) return;
    setBusy(true);
    try {
      const updated = await updateExerciseMuscles(exercise.id, musclesDraft);
      if (onMusclesSaved) onMusclesSaved(updated);
      setMusclesDraft(null);
      return true;
    } finally {
      setBusy(false);
    }
  }

  // A gated write, saved on tap. The toggle moves at once and goes back if the save fails, so it
  // never shows a choice the server didn't keep.
  async function saveKind(next) {
    const previous = shownKind;
    setShownKind(next);
    setBusy(true);
    try {
      const updated = await updateExerciseLoadType(exercise.id, fieldsForKind(next).loadType);
      if (onLoadTypeSaved) onLoadTypeSaved(updated);
    } catch (error) {
      setShownKind(previous);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  // The usual answer is stored as none, so an exercise keeps following it. The switch sends the saved bar,
  // not one still being stepped, which closing saves.
  async function savePlates(show, weight) {
    const usual = showsPlates({ ...plateExercise, showPlates: null });
    const barWeight = weight === usualBarWeight(plateExercise, unit) ? null : weight;
    await setExercisePlates(personId, exerciseId, { showPlates: show === usual ? null : show, barWeight, barUnit: barWeight == null ? null : unit });
    if (onExerciseChanged) await onExerciseChanged();
  }

  async function togglePlates(next) {
    setPlatesOn(next);
    setBusy(true);
    try {
      await savePlates(next, savedBar);
    } catch (error) {
      setPlatesOn(!next);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  async function saveBar() {
    setBusy(true);
    try {
      await savePlates(platesOn, bar);
      return true;
    } finally {
      setBusy(false);
    }
  }

  // Saved on choosing, like the measure above, and put back the same way if the save fails.
  async function savePicture(next) {
    if (next === shownPicture) return;
    const previous = shownPicture;
    setShownPicture(next);
    setBusy(true);
    try {
      const updated = await updateExercisePicture(exercise.id, next);
      if (onPictureSaved) onPictureSaved(updated);
    } catch (error) {
      setShownPicture(previous);
      throw error;
    } finally {
      setBusy(false);
    }
  }

  // Closing (the X, Done, or Escape -- Modal routes all three through onClose) SAVES what was
  // edited: picking muscles or typing a note and then leaving reads as done. Tags, the measure and
  // setup fields save the moment they're tapped, so there is never anything to "discard" on a
  // plain close, and no confirm.
  //
  // The name and standing note used to save on blur, which locked every control while the save
  // ran, so a tap on a tag straight after typing a note did nothing (1.5 test pass). They save
  // here instead, and closing WAITS for them: they are free text, and a closed dialog would throw
  // the words away if the save failed (frontend-core.md: a gate over free text without a
  // preserved draft is the silently-lost outcome). On a failure or an offline refusal the dialog
  // stays open with the text, says so, and offers "Discard changes". The gated write's own toast
  // says why.
  //
  // A muscle edit alone is not free text and keeps its old shape: the dialog closes at once and
  // the toast reports a failure after it has gone. Offline there is no draft to save -- every
  // field is disabled -- so this only matters when signal drops after the edit.
  const nameEdited = canRename && name.trim() !== '' && name.trim() !== exercise.name;
  const noteEdited = note.trim() !== (exercise?.note || '');
  const barEdited = canPlate && platesOn && bar !== savedBar;
  async function handleClose() {
    if (closing) return;
    if (!nameEdited && !noteEdited && !barEdited) {
      if (musclesDraft) guardedSaveMuscles();
      onClose();
      return;
    }
    setClosing(true);
    const saves = [];
    if (nameEdited) saves.push(guardedSaveName());
    if (noteEdited) saves.push(guardedSaveNote());
    if (barEdited) saves.push(guardedSaveBar());
    if (musclesDraft) saves.push(guardedSaveMuscles());
    const results = await Promise.all(saves);
    if (results.every((saved) => saved === true)) {
      onClose();
      return;
    }
    setClosing(false);
    setUnsavedText(true);
  }

  // A standing reminder for this exercise (e.g. "keep elbows tucked", "go light -- bad
  // knee"), shown every session -- distinct from the per-session note reachable from the
  // exercise screen's note glyph. Saved when the dialog closes (handleClose), like the name.
  async function saveNote() {
    const trimmed = note.trim();
    if (trimmed === (exercise.note || '')) return true;
    setBusy(true);
    try {
      await setPersistentNote(personId, exerciseId, trimmed);
      if (onExerciseChanged) await onExerciseChanged();
      return true;
    } finally {
      setBusy(false);
    }
  }

  // The exercise's currently-applied tag names, compared case-insensitively so a chip's selected
  // state matches regardless of how the vocabulary happens to be cased.
  const selectedLower = new Set(appliedTagNames.map((n) => n.toLowerCase()));
  const isSelected = (tagName) => selectedLower.has(tagName.toLowerCase());

  // Apply the full new set of selected tag names, then let the parent refetch the exercise.
  // createdNew flags that a brand-new name was introduced, so the account tag list gets refetched
  // too (so it shows up as a chip).
  async function applyTags(selectedNames, createdNew = false) {
    setBusy(true);
    try {
      await setExerciseTags(personId, exerciseId, selectedNames);
      await onTagsChanged(createdNew);
    } finally {
      setBusy(false);
    }
  }

  const atTagLimit = appliedTagNames.length >= FIELD_LIMITS.maxTagsPerExercise;

  async function toggleTag(tagName) {
    if (busy) return;
    const removing = isSelected(tagName);
    if (!removing && atTagLimit) {
      setTagLimitHit(true);
      return;
    }
    setTagLimitHit(false);
    const next = removing
      ? appliedTagNames.filter((n) => n.toLowerCase() !== tagName.toLowerCase())
      : [...appliedTagNames, tagName];
    await applyTags(next);
  }

  async function addTag() {
    const trimmed = newTagName.trim();
    if (!trimmed || busy) return;
    if (isSelected(trimmed)) {
      setNewTagName(''); // already applied -- nothing to do
      return;
    }
    if (atTagLimit) {
      setTagLimitHit(true); // the typed name stays, to use once a tag is taken off
      return;
    }
    await applyTags([...appliedTagNames, trimmed], true);
    // Cleared only once it saved: a refused or failed save keeps what was typed.
    setNewTagName('');
  }

  async function addField() {
    const trimmed = newFieldName.trim();
    if (!trimmed) return;
    await addCustomField(personId, exerciseId, trimmed);
    setNewFieldName('');
    await onFieldsChanged();
  }

  async function renameField(field, fieldName) {
    const trimmed = fieldName.trim();
    if (!trimmed || trimmed === field.name) return;
    await updateCustomField(personId, exerciseId, field.id, { name: trimmed });
    await onFieldsChanged();
  }

  async function removeField(field) {
    await removeCustomField(personId, exerciseId, field.id);
    await onFieldsChanged();
  }

  // showServerMessage: renaming can be refused for a reason the person can act on -- not their
  // exercise (403), or other people have already logged against it (409, which names the owner to
  // ask). Those sentences are the point of the refusal; the generic fallback would bury them.
  const guardedSaveName = run(saveName, {
    offlineMessage: 'Editing needs a connection.',
    showServerMessage: true,
    onError: setNameProblem,
  });
  const guardedSaveNote = run(saveNote, { offlineMessage: 'Editing needs a connection.' });
  // showServerMessage for the same reason as rename: a 403 here says whose exercise it is.
  // Its own errorMessage because closing can fire it: "That didn't save" alone wouldn't say what,
  // once the modal has gone.
  const guardedSaveMuscles = run(saveMuscles, {
    offlineMessage: 'Editing needs a connection.',
    errorMessage: "Your muscle changes didn't save. Try again.",
    showServerMessage: true,
  });
  const guardedSaveKind = run(saveKind, { offlineMessage: 'Editing needs a connection.' });
  const guardedSavePicture = run(savePicture, {
    offlineMessage: 'Editing needs a connection.',
    errorMessage: "Your picture didn't save. Try again.",
    showServerMessage: true,
  });
  const guardedTogglePlates = run(togglePlates, { offlineMessage: 'Editing needs a connection.' });
  const guardedSaveBar = run(saveBar, { offlineMessage: 'Editing needs a connection.' });
  const guardedToggleTag = run(toggleTag, { offlineMessage: 'Editing needs a connection.' });
  const guardedAddTag = run(addTag, { offlineMessage: 'Editing needs a connection.' });
  const guardedAddField = run(addField, { offlineMessage: 'Editing needs a connection.' });
  const guardedRenameField = run(renameField, { offlineMessage: 'Editing needs a connection.' });
  const guardedRemoveField = run(removeField, { offlineMessage: 'Editing needs a connection.' });
  const guardedRequestDelete = run(onRequestDelete, { offlineMessage: 'Deleting needs a connection.' });

  return (
    // initialFocus="dialog": the first control here is a text field (Name for an owned exercise,
    // otherwise the Standing note textarea), and autofocusing either pops the mobile keyboard the
    // instant this opens -- covering half the modal before anyone's had a chance to see what's in
    // it, let alone decide they meant to edit that field. See Modal.jsx's own comment for why
    // landing on the dialog is an accepted landing spot, not a downgrade.
    <Modal
      width={360}
      onClose={picking ? closePicker : choosingPlates ? closePlates : handleClose}
      title={picking ? 'Choose a picture' : choosingPlates ? 'Your plates' : 'Customize this exercise'}
      initialFocus="dialog"
    >
      {picking && (
        <ExercisePicturePicker
          exerciseName={exercise.name}
          catalog={catalog}
          value={shownPicture}
          onPick={(key) => {
            closePicker();
            guardedSavePicture(key);
          }}
        />
      )}
      {choosingPlates && (
        <>
          <p className="household-plates-note">One list for everyone here.</p>
          <HouseholdPlates onSaved={closePlates} />
        </>
      )}
      <div hidden={picking || choosingPlates}>
      <div style={{ marginBottom: 18 }}>
        <span style={mine ? ownBadgeStyle : neutralBadgeStyle}>{badgeText}</span>
      </div>

      <OfflineNotice message="Editing needs a connection. Your current setup is still shown below." />

      {canRename && (
        <>
          <SectionLabel>Name</SectionLabel>
          <div style={{ display: 'flex', gap: 8, marginBottom: nameProblem ? 0 : 20 }}>
            <input
              value={name}
              aria-label="Exercise name"
              aria-invalid={!!nameProblem || undefined}
              aria-describedby={nameProblem ? 'exercise-name-problem' : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setNameProblem(null);
              }}
              maxLength={FIELD_LIMITS.exerciseName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  guardedSaveName();
                }
              }}
              disabled={locked}
              style={{ ...inputStyle, opacity: locked ? 0.6 : 1 }}
            />
            <Button variant="dark" size="sm" onClick={guardedSaveName} disabled={locked || !name.trim() || name.trim() === exercise.name}>
              Save
            </Button>
          </div>
          {nameProblem && (
            <div id="exercise-name-problem" role="alert" className="field-error" style={{ marginBottom: 20 }}>
              {nameProblem}
            </div>
          )}
        </>
      )}

      {/* Hidden rather than greyed out. Creator stamps are set once and never transferred, so
          there are no circumstances under which this login could rename this row -- and per
          ProfileTab, "disabling is for something you could do under other circumstances". The NAME
          still shows, because it is genuinely useful to read; only the control goes. Same shape as
          AppSettingsTab's owner-only unit, which renders the value plus who to ask. */}
      {isHousehold && !canRename && (
        <>
          <SectionLabel>Name</SectionLabel>
          <div style={readOnlyValueStyle}>{exercise.name}</div>
          <div style={readOnlyHintStyle}>{renameHint}</div>
        </>
      )}

      {canEditPicture && (
        <PictureField
          buttonRef={rowRef}
          imageKey={shownPicture}
          exerciseName={exercise.name}
          catalog={catalog}
          disabled={locked}
          onChoose={openPicker}
          style={{ marginBottom: 'var(--space-5)' }}
        />
      )}

      {canPlate && (
        <div className="plates-field">
          <SectionLabel>Plates</SectionLabel>
          <div className="settings-switch-row">
            <span className="settings-switch-label">Show them in <span style={{ whiteSpace: 'nowrap' }}>How-to</span></span>
            <Switch checked={platesOn} onChange={guardedTogglePlates} label="Show plates in How-to" disabled={locked} />
          </div>
          {platesOn && (
            <>
              <WeightRepsStepper
                label={machine ? `Empty machine (${unit})` : `Your bar (${unit})`}
                unit={unit}
                size="sm"
                value={bar}
                max={FIELD_LIMITS.maxWeight}
                atMin={bar <= 0}
                onDec={() => setBar((b) => Math.max(0, b - BAR_STEP[unit]))}
                onInc={() => setBar((b) => b + BAR_STEP[unit])}
                onChange={(typed) => setBar(Math.max(0, typed ?? usualBarWeight(plateExercise, unit)))}
              />
              {isOwner && (
                <button ref={platesRowRef} type="button" className="plates-field-row pressable" onClick={() => setChoosingPlates(true)}>
                  <span>Household’s plates</span>
                  <span className="plates-field-row-value">
                    {householdPairs(account, unit) ? 'What we own' : 'Full gym set'}
                    <IconChevronRight size={16} />
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      <SectionLabel>Standing note</SectionLabel>
      <div style={{ fontSize: 12, color: 'var(--color-muted)', marginBottom: 8 }}>Shown every time you do this exercise</div>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        disabled={locked}
        maxLength={FIELD_LIMITS.note}
        rows={2}
        placeholder="e.g. Keep elbows tucked, bad knee, go light"
        style={{ ...inputStyle, width: '100%', resize: 'vertical', fontFamily: 'inherit', marginBottom: 20, opacity: locked ? 0.6 : 1 }}
      />

      {distance?.unit && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <SectionLabel>Distance in</SectionLabel>
          <SegmentedToggle ariaLabel="Distance in" fill value={distance.unit} onChange={distance.onUnitChange} options={DISTANCE_UNIT_OPTIONS} />
        </div>
      )}
      {distance && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <SectionLabel>Added weight</SectionLabel>
          <div className="settings-switch-row">
            <span className="settings-switch-label">Vest or backpack</span>
            <Switch checked={distance.addedWeight} onChange={distance.onAddedWeightChange} label="Vest or backpack" />
          </div>
        </div>
      )}

      {canEditLoadType && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <SectionLabel>Measured in</SectionLabel>
          <SegmentedToggle
            ariaLabel="Measured in"
            fill
            value={shownKind}
            onChange={(next) => {
              if (next !== shownKind && !locked) guardedSaveKind(next);
            }}
            options={EXERCISE_KIND_OPTIONS.filter((o) => o.value !== 'time')}
          />
        </div>
      )}

      {canEditMuscles && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <SectionLabel>Muscles worked</SectionLabel>
          <MusclePicker value={shownMuscles} onChange={setMusclesDraft} disabled={locked} />
          {musclesDraft && (
            <Button variant="dark" size="sm" onClick={guardedSaveMuscles} disabled={locked} style={{ marginTop: 'var(--space-3)' }}>
              Update muscles
            </Button>
          )}
        </div>
      )}

      <SectionLabel>Tags</SectionLabel>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        {allTags.map((t) => {
          const active = isSelected(t.name);
          return (
            <button
              key={t.id}
              onClick={() => guardedToggleTag(t.name)}
              disabled={locked}
              aria-pressed={active}
              style={{
                padding: '8px 14px',
                borderRadius: 999,
                // A tag of one long word wraps inside its chip rather than pushing the dialog wide.
                maxWidth: '100%',
                overflowWrap: 'anywhere',
                textAlign: 'left',
                border: `1px solid ${active ? 'var(--color-accent)' : 'var(--color-border)'}`,
                background: active ? 'var(--color-accent)' : 'var(--color-surface)',
                color: active ? '#fff' : 'var(--color-text)',
                fontSize: 13,
                fontWeight: 700,
                cursor: locked ? 'not-allowed' : 'pointer',
                opacity: locked ? 0.6 : 1,
              }}
            >
              {t.name}
            </button>
          );
        })}
        {allTags.length === 0 && (
          <div style={{ fontSize: 13, color: 'var(--color-muted)' }}>No tags yet.</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <input
          value={newTagName}
          onChange={(e) => {
            setNewTagName(e.target.value);
            setTagLimitHit(false);
          }}
          maxLength={FIELD_LIMITS.tagName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              guardedAddTag();
            }
          }}
          disabled={locked}
          placeholder="New tag"
          style={{ ...inputStyle, opacity: locked ? 0.6 : 1 }}
        />
        <Button variant="dark" size="sm" onClick={guardedAddTag} disabled={locked || !newTagName.trim()}>
          Add
        </Button>
      </div>
      {tagLimitHit && (
        <p role="status" style={{ margin: '-12px 0 20px', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
          Up to {FIELD_LIMITS.maxTagsPerExercise} tags on one exercise. Take one off to add another.
        </p>
      )}

      <SectionLabel>Setup fields</SectionLabel>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
        {customFields.map((field) => (
          <div key={field.id} style={{ display: 'flex', gap: 8 }}>
            <input
              defaultValue={field.name}
              onBlur={(e) => guardedRenameField(field, e.target.value)}
              maxLength={FIELD_LIMITS.customFieldName}
              disabled={locked}
              style={{ ...inputStyle, flex: 1, opacity: locked ? 0.6 : 1 }}
            />
            <button
              onClick={() => guardedRemoveField(field)}
              disabled={locked}
              aria-label={`Remove ${field.name}`}
              style={{ ...smallButtonStyle, background: 'var(--color-subtle-bg)', color: 'var(--color-danger)', opacity: locked ? 0.5 : 1, cursor: locked ? 'not-allowed' : 'pointer' }}
            >
              &times;
            </button>
          </div>
        ))}
        {customFields.length === 0 && (
          <div style={{ fontSize: 13, color: 'var(--color-muted)' }}>No custom fields yet.</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <input
          value={newFieldName}
          onChange={(e) => setNewFieldName(e.target.value)}
          maxLength={FIELD_LIMITS.customFieldName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              guardedAddField();
            }
          }}
          disabled={locked}
          placeholder="Add a field (e.g. seat height)"
          style={{ ...inputStyle, opacity: locked ? 0.6 : 1 }}
        />
        <Button variant="dark" size="sm" onClick={guardedAddField} disabled={locked || !newFieldName.trim()}>
          Add
        </Button>
      </div>

      {/* Owner-only, and unconditionally so: DELETE_SHARED_RESOURCE has no DELETE_OWN counterpart
          for exercises (a shared row other people's history points at is not its creator's alone to
          remove -- backend-core.md), and ExerciseService.remove consults no creator stamp. So this
          button 403'd for EVERY member on EVERY exercise, including ones they created themselves.
          Hidden rather than disabled, per ProfileTab. `isMember` fails open on an unknown
          membership, same as everywhere else -- the server is still what refuses. */}
      {isHousehold && !isMember && (
        <button
          onClick={guardedRequestDelete}
          disabled={!online}
          style={{ ...cancelButtonStyle, width: '100%', color: 'var(--color-danger)', marginBottom: 10, opacity: online ? 1 : 0.5, cursor: online ? 'pointer' : 'not-allowed' }}
        >
          Delete this exercise
        </button>
      )}

      {unsavedText && (
        <>
          <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)', marginBottom: 10 }}>
            Your changes haven&rsquo;t saved. Press Done to try again, or discard them.
          </div>
          <button onClick={onClose} style={{ ...cancelButtonStyle, width: '100%', marginBottom: 10 }}>
            Discard changes
          </button>
        </>
      )}
      {/* aria-disabled, not disabled, while saving: a natively disabled button drops the focus out
          of the dialog, where Escape no longer reaches it (see Button.jsx). handleClose ignores a
          second press itself. */}
      <button
        onClick={handleClose}
        aria-disabled={closing || undefined}
        aria-busy={closing || undefined}
        style={{ ...cancelButtonStyle, width: '100%', opacity: closing ? 0.5 : 1, cursor: closing ? 'progress' : 'pointer' }}
      >
        Done
      </button>
      </div>
    </Modal>
  );
}

// 16px avoids iOS Safari's input-zoom -- see ExercisePicker.jsx's fontSize comment.
// minWidth 0: a text input's flex minimum is its `size` (20 characters of the current font), so in
// a wider font than Apple's the field refused to shrink and pushed its Save/Add button out past the
// dialog's edge (1.5 test pass, Linux Chromium). The dialog's own width is unchanged.
const inputStyle = {
  flex: 1,
  minWidth: 0,
  boxSizing: 'border-box',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 16,
};

const smallButtonStyle = {
  padding: '10px 16px',
  background: 'var(--color-dark)',
  color: '#fff',
  border: 'none',
  borderRadius: 'var(--radius-md)',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

const ownBadgeStyle = {
  display: 'inline-block',
  padding: '4px 10px',
  borderRadius: 999,
  background: 'var(--color-highlight-bg)',
  color: 'var(--color-highlight-text)',
  border: '1px solid var(--color-highlight-border)',
  fontSize: 12,
  fontWeight: 700,
};

// The value of a field this login may not change, plus who can. Mirrors AppSettingsTab's
// owner-only default-unit block: the value at reading weight, the authority beneath it in muted
// small text. Deliberately NOT a bordered surface panel -- check-design-primitives.sh ratchets
// hand-rolled cards, and a box here would read as a disabled input anyway.
const readOnlyValueStyle = {
  // --text-base (body), NOT --text-md: that one is reserved for inputs at the iOS zoom threshold,
  // and this is deliberately not an input.
  fontSize: 'var(--text-base)',
  fontWeight: 'var(--weight-semibold)',
  marginBottom: 'var(--space-1)',
};

const readOnlyHintStyle = {
  fontSize: 'var(--text-xs)',
  color: 'var(--color-muted)',
  lineHeight: 1.4,
  marginBottom: 20,
};

// Serves three cases now -- preloaded, somebody else's, and unattributed. Accent means "yours",
// neutral means "not yours", at a glance.
const neutralBadgeStyle = {
  display: 'inline-block',
  padding: '4px 10px',
  borderRadius: 999,
  background: 'var(--color-subtle-bg)',
  color: 'var(--color-muted)',
  fontSize: 12,
  fontWeight: 700,
};
