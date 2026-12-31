import { useRef, useState } from 'react';
import SectionLabel from '../shared/SectionLabel';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import PersonCircle from '../shared/PersonCircle';
import PersonColorGrid from '../shared/PersonColorGrid';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { usePlayPeople } from '../timed/playPeople';
import { setPersonColor, updatePerson } from '../../api/people';
import { colorByKey } from '../../utils/personColors';
import { FIELD_LIMITS } from '../../utils/fieldLimits';

// How a person shows up: their name and their color. Shared by the People list's edit sheet
// (PeopleSection) and the You card's own (OwnPersonSheet below), for somebody who never sees that list.

export function NameBlock({ person, onRename }) {
  const [name, setName] = useState(person.name);
  const [nameError, setNameError] = useState(false);
  // Return goes through Save itself, so it is held back without signal exactly as a tap is.
  const saveRef = useRef(null);
  const changed = name.trim() !== person.name;

  function saveName() {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(true);
      return undefined;
    }
    return onRename(trimmed);
  }

  return (
    <section className="person-sheet__block" aria-label="Name">
      <SectionLabel as="h3" style={sheetHeadingStyle}>Name</SectionLabel>
      <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <input
            aria-label="Name"
            className="input"
            value={name}
            maxLength={FIELD_LIMITS.personName}
            enterKeyHint="done"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && changed) saveRef.current?.click();
            }}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(false);
            }}
            style={nameError ? { borderColor: 'var(--color-danger)' } : undefined}
          />
          {nameError && <div style={fieldErrorStyle}>Enter a name.</div>}
        </div>
        <OfflineDisabledWrap message="Renaming a person needs a connection.">
          <Button ref={saveRef} size="md" onClick={saveName} disabled={!changed}>
            Save
          </Button>
        </OfflineDisabledWrap>
      </div>
    </section>
  );
}

const COLOR_OFFLINE = 'Changing a color needs a connection.';

/** A tap saves at once; the preview changes with it. */
export function ColorBlock({ person }) {
  const { refreshPeople } = useAuth();
  const { colorKey } = usePlayPeople()(person.id);
  const { online, run } = useGatedMutation();
  // The last color tapped, shown until it is saved (or refused, which puts the saved one back).
  const [picked, setPicked] = useState(null);
  const waiting = useRef(null);
  const saving = useRef(false);
  const shown = colorByKey(picked ?? colorKey);

  const save = run(
    async (key) => {
      await setPersonColor(person.id, key);
      return true;
    },
    {
      offlineMessage: COLOR_OFFLINE,
      errorMessage: "Couldn't save that color.",
    },
  );

  // One save at a time, so several quick taps can't arrive out of order: whatever was tapped last while
  // one was on its way goes next.
  async function pick(key) {
    waiting.current = key;
    setPicked(key);
    if (saving.current) return;
    saving.current = true;
    while (waiting.current) {
      const next = waiting.current;
      waiting.current = null;
      const saved = await save(next);
      if (!saved) waiting.current = null;
      // Failed or not, what the server has is what shows. Saved but not read back (a weak connection), the
      // color tapped stays: the list still has the old one, and going back to it read as a failed save.
      if (!waiting.current) {
        const read = await refreshPeople().then(() => true, () => false);
        if (!waiting.current && (read || !saved)) setPicked(null);
      }
    }
    saving.current = false;
  }

  return (
    <section className="person-sheet__block" aria-label="Color">
      <SectionLabel as="h3" style={sheetHeadingStyle}>Color</SectionLabel>
      <div className="color-preview">
        <PersonCircle personId={person.id} size={48} previewColor={shown.key} />
        <div>
          <strong>{shown.name}</strong>
          <p>
            {/* The swatches are off without a connection (a Tier-3 write), and a phone never shows their tooltip. */}
            {online
              ? `Shows on ${person.name}’s pill, in routines and on the finish screen.`
              : COLOR_OFFLINE}
          </p>
        </div>
      </div>
      <PersonColorGrid value={shown.key} personId={person.id} onPick={pick} />
    </section>
  );
}

/** Somebody's own name and color, from Profile's You card. */
export function OwnPersonSheet({ person, onClose }) {
  const { refreshPeople } = useAuth();
  const { showToast } = useUI();
  const { run } = useGatedMutation();
  const rename = run(
    async (name) => {
      await updatePerson(person.id, name);
      await refreshPeople();
      showToast('Name saved');
    },
    {
      offlineMessage: 'Renaming a person needs a connection.',
      errorMessage: "Couldn't save that name.",
    },
  );
  return (
    <Modal width={420} onClose={onClose} title={person.name} initialFocus="dialog">
      <NameBlock person={person} onRename={rename} />
      <ColorBlock person={person} />
    </Modal>
  );
}

// A heading inside the sheet: SectionLabel's own recipe, without the page-level top margin.
export const sheetHeadingStyle = {
  margin: '0 0 var(--space-2)',
};

const fieldErrorStyle = {
  marginTop: 6,
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--color-danger)',
};
