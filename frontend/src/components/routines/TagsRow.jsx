import { useState } from 'react';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useTags } from '../../hooks/useTags';
import { CLIENTS_SEE_TAGS } from '../../utils/tagWords';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { WORKOUT_TYPES, isWorkoutType, orderedTags, sameTag } from '../../utils/workoutType';
import Button from '../shared/Button';
import Input from '../shared/Input';
import Modal from '../shared/Modal';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight } from '../shared/icons';
import { toggleDraftTag } from './routineDraft';

// A routine's tags in the builder: Huddle's workout types with its suggestion on already, then the household's
// own tags, the same list and the same rules as an exercise's (ConfigureExerciseModal). It changes the person's
// draft like everything else on the page, so it is saved by the routine's Save.
//
// The row is on the page once the person has picked something; until then Tags is under More options, which
// opens the same sheet (MoreOptions.jsx). `suggestion` is Huddle's type for the exercises on the page now
// (utils/workoutType.js), or null.

/** Whether the person chose anything: Huddle's suggestion alone is not it, and taking it off is. */
export const hasOwnTags = (draft) => (draft.tags?.length ?? 0) > 0 || draft.suggestedTagOff === true;

/** The tags it has, or what they are for. */
export function tagsLine(draft, suggestion) {
  return orderedTags(draft, suggestion).join(', ') || 'What kind of workout is it?';
}

export default function TagsRow({ draft, suggestion, onOpen }) {
  return (
    <button type="button" className="routine-builder-switch-row tags-row" aria-haspopup="dialog" onClick={onOpen}>
      <span>
        <strong>Tags</strong>{' '}
        <span className="routine-builder-switch-hint tags-row-line">{tagsLine(draft, suggestion)}</span>
      </span>{' '}
      <span className="tags-row-action">
        {orderedTags(draft, suggestion).length > 0 ? 'Edit' : 'Add'}
        <IconChevronRight size={18} />
      </span>
    </button>
  );
}

export function TagsSheet({ draft, suggestion, onChange, onClose }) {
  const { tags: household } = useTags();
  const { hasPrivateClients } = useAccountAccess();
  const [newName, setNewName] = useState('');
  const [limitHit, setLimitHit] = useState(false);

  const on = orderedTags(draft, suggestion);
  const isOn = (name) => on.some((tag) => sameTag(tag, name));
  const full = on.length >= FIELD_LIMITS.maxTagsPerExercise;
  const types = WORKOUT_TYPES.map((type) => type.name);
  // The household's list, and what this draft holds that isn't on it yet (typed here, not saved).
  const listed = household.map((tag) => tag.name).filter((name) => !isWorkoutType(name));
  const own = [...listed, ...on.filter((name) => !isWorkoutType(name) && !listed.some((tag) => sameTag(tag, name)))];

  function toggle(name) {
    const refused = full && !isOn(name);
    setLimitHit(refused);
    if (!refused) onChange((d) => toggleDraftTag(d, name, suggestion));
    return !refused;
  }

  function add(e) {
    e.preventDefault();
    const typed = newName.trim();
    if (!typed) return;
    // A name already there, in any case, is that tag as it is spelled there (TagService.getOrCreate).
    const name = [...types, ...own].find((tag) => sameTag(tag, typed)) ?? typed;
    // At the limit the typed name stays, to use once a tag is taken off.
    if (isOn(name) || toggle(name)) setNewName('');
  }

  const chip = (name) => (
    <button
      key={name}
      type="button"
      aria-pressed={isOn(name)}
      className={`filter-chip tag-chip pressable${isOn(name) ? ' filter-chip--on' : ''}`}
      onClick={() => toggle(name)}
    >
      {name}
      {name === suggestion && (
        <>
          {' '}
          <span className="tag-chip-hint">Suggested</span>
        </>
      )}
    </button>
  );

  return (
    <Modal title="Tags" onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      <SectionLabel>Workout type tags</SectionLabel>
      <div className="tag-chips">{types.map(chip)}</div>
      <SectionLabel>Your tags</SectionLabel>
      {own.length > 0 ? <div className="tag-chips">{own.map(chip)}</div> : <p className="tags-note">No tags yet.</p>}
      <form className="tags-new" onSubmit={add}>
        <Input
          aria-label="New tag"
          placeholder="New tag"
          value={newName}
          maxLength={FIELD_LIMITS.tagName}
          autoComplete="off"
          onChange={(e) => {
            setNewName(e.target.value);
            setLimitHit(false);
          }}
        />
        <Button type="submit" variant="dark" size="sm" disabled={!newName.trim()}>
          Add
        </Button>
      </form>
      <p className="tags-note" role="status">
        {limitHit
          ? `Up to ${FIELD_LIMITS.maxTagsPerExercise} tags on one routine. Take one off to add another.`
          : hasPrivateClients
            ? `${CLIENTS_SEE_TAGS} A shared link shows only the workout type tags.`
            : 'Your own tags stay in your household. A shared link shows only the workout type tags.'}
      </p>
      <Button variant="primary" fullWidth onClick={onClose}>
        Done
      </Button>
    </Modal>
  );
}
