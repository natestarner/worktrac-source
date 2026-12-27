import { useState } from 'react';
import { useTags } from '../../hooks/useTags';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { WORKOUT_TYPES, isWorkoutType, orderedTags, sameTag } from '../../utils/workoutType';
import Button from '../shared/Button';
import Input from '../shared/Input';
import Modal from '../shared/Modal';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight } from '../shared/icons';
import { toggleDraftTag } from './routineDraft';

// The builder's Tags row, and the sheet it opens: Huddle's workout types with its suggestion on already, then
// the household's own tags, the same list and the same rules as an exercise's (ConfigureExerciseModal). It
// changes the person's draft like everything else on the page, so it is saved by the routine's Save.
//
// `suggestion` is Huddle's type for the exercises on the page now (utils/workoutType.js), or null.
export default function TagsRow({ draft, suggestion, onChange }) {
  const { tags: household } = useTags();
  const [open, setOpen] = useState(false);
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

  let line = on.join(', ');
  if (!line) line = draft.rows.length === 0 ? 'Huddle suggests one from your exercises.' : 'What kind of workout is it?';

  return (
    <>
      <button type="button" className="routine-builder-switch-row tags-row" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span>
          <strong>Tags</strong>{' '}
          <span className="routine-builder-switch-hint tags-row-line">{line}</span>
        </span>{' '}
        <span className="tags-row-action">
          {on.length > 0 ? 'Edit' : 'Add'}
          <IconChevronRight size={18} />
        </span>
      </button>
      {open && (
        <Modal title="Tags" onClose={() => setOpen(false)} align="bottom" width={480} initialFocus="dialog">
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
              : 'Your own tags stay in your household. A shared link shows only the workout type tags.'}
          </p>
          <Button variant="primary" fullWidth onClick={() => setOpen(false)}>
            Done
          </Button>
        </Modal>
      )}
    </>
  );
}
