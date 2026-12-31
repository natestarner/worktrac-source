import { useId, useRef, useState } from 'react';
import { setHouseholdPlates } from '../../api/account';
import { useAuth } from '../../context/AuthContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import {
  CHANGE_SIZES,
  FULL_SET,
  HOME_GYM_PAIRS,
  householdChange,
  householdPairs,
  MAX_PAIRS,
  PLATE_SIZES,
} from '../../utils/plates';
import IconButton from '../shared/IconButton';
import SegmentedToggle from '../shared/SegmentedToggle';
import { IconChevronDown, IconMinus, IconPlus } from '../shared/icons';

// The plates the household owns, for the drawing in How-to: one list for everyone, in the household's unit.
// Shown in App settings and, from an exercise with a bar, inside Customize. Owner only (MANAGE_HOUSEHOLD),
// so the caller doesn't offer it to anyone else.
//
// Each tap saves at once, as every other setting does: it waited for a Save button, and Back threw the change away
// unsaid. Taps while one is on its way are sent together after it, so the last one always wins. Change plates sit
// closed underneath, with either choice: few people have any, and a gym's set doesn't include them.
export default function HouseholdPlates() {
  const { account, refreshPeople } = useAuth();
  const unit = account?.defaultUnit || 'lb';
  const savedPairs = householdPairs(account, unit);
  const savedChange = householdChange(account, unit);
  // What they are changing it to: undefined for nothing yet, null for a full gym set.
  const [draft, setDraft] = useState(undefined);
  const [changeDraft, setChangeDraft] = useState(undefined);
  const waitingRef = useRef(null); // the list still to send
  const sendingRef = useRef(false);
  const ownedRef = useRef(savedPairs);
  const { online, run } = useGatedMutation({ errorMessage: 'Your plates didn’t save. Try again.' });
  const pairs = draft === undefined ? savedPairs : draft;
  const change = changeDraft ?? savedChange;
  const locked = !online;

  async function send() {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      while (waitingRef.current) {
        const next = waitingRef.current;
        waitingRef.current = null;
        const small = Object.fromEntries(Object.entries(next.change).filter(([, count]) => count > 0));
        const list = { ...next.pairs, ...small };
        await setHouseholdPlates(unit, Object.keys(list).length ? list : null);
        if (!waitingRef.current) await refreshPeople();
      }
    } finally {
      // Saved, or refused and said so: either way what is on screen is what is saved.
      waitingRef.current = null;
      sendingRef.current = false;
      setDraft(undefined);
      setChangeDraft(undefined);
    }
  }
  const guardedSend = run(send, { offlineMessage: 'Changing this needs a connection.' });

  function save(nextPairs, nextChange) {
    if (nextPairs) ownedRef.current = nextPairs;
    if (same(nextPairs, pairs) && same(nextChange, change)) return;
    setDraft(nextPairs);
    setChangeDraft(nextChange);
    waitingRef.current = { pairs: nextPairs, change: nextChange };
    guardedSend();
  }

  return (
    <div className="household-plates">
      <SegmentedToggle
        ariaLabel="Plates to load with"
        fill
        disabled={locked}
        value={pairs ? 'own' : 'gym'}
        // Back to "What we own" brings back what was there, not the starting list.
        onChange={(next) => save(next === 'gym' ? null : (ownedRef.current ?? HOME_GYM_PAIRS[unit]), change)}
        options={[
          { value: 'gym', label: 'Full gym set' },
          { value: 'own', label: 'What we own' },
        ]}
      />
      {pairs ? (
        <PlateRows sizes={PLATE_SIZES[unit]} pairs={pairs} unit={unit} disabled={locked} onChange={(next) => save(next, change)} />
      ) : (
        <p className="household-plates-note">{FULL_SET[unit]}, as many as it takes.</p>
      )}
      <ChangePlates unit={unit} pairs={change} disabled={locked} onChange={(next) => save(pairs, next)} />
    </div>
  );
}

function ChangePlates({ unit, pairs, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const owned = CHANGE_SIZES[unit].filter((size) => pairs[size] > 0).length;
  return (
    <div className="change-plates">
      <button
        type="button"
        className="plates-field-row pressable"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        <span>Small plates, under {ORDINARY_LEAST[unit]}</span>
        <span className="plates-field-row-value">
          {owned === 0 ? 'None' : `${owned} size${owned === 1 ? '' : 's'}`}
          <IconChevronDown size={16} className={`muscle-group-chevron${open ? ' muscle-group-chevron--open' : ''}`} />
        </span>
      </button>
      {open && (
        <div id={id}>
          <p className="household-plates-note">Often called change plates, for going up by less than {SMALLEST_STEP[unit]}.</p>
          <PlateRows sizes={CHANGE_SIZES[unit]} pairs={pairs} unit={unit} disabled={disabled} onChange={onChange} />
        </div>
      )}
    </div>
  );
}

// The least a weight can go up by without them: one of the smallest ordinary plate on each side.
const SMALLEST_STEP = { lb: '5 lb', kg: '2.5 kg' };
// The smallest plate in the ordinary list above, which these are all lighter than.
const ORDINARY_LEAST = { lb: '2.5 lb', kg: '1.25 kg' };

function PlateRows({ sizes, pairs, unit, disabled, onChange }) {
  return (
    <ul className="plate-rows">
      {sizes.map((size) => (
        <li key={size} className={`plate-row${pairs[size] ? '' : ' plate-row--none'}`}>
          <span className="plate-row-size">
            {size} {unit}
          </span>
          <IconButton
            icon={IconMinus}
            label={`One pair fewer of ${size} ${unit}`}
            disabled={disabled || pairs[size] <= 0}
            onClick={() => onChange({ ...pairs, [size]: pairs[size] - 1 })}
          />
          <span className="plate-row-count" aria-live="polite">
            {pairsText(pairs[size])}
          </span>
          <IconButton
            icon={IconPlus}
            label={`One pair more of ${size} ${unit}`}
            disabled={disabled || pairs[size] >= MAX_PAIRS}
            onClick={() => onChange({ ...pairs, [size]: pairs[size] + 1 })}
          />
        </li>
      ))}
    </ul>
  );
}

function pairsText(count) {
  if (!count) return 'None';
  return count === 1 ? '1 pair' : `${count} pairs`;
}

function same(a, b) {
  if (!a || !b) return a === b;
  return Object.keys(a).every((size) => a[size] === b[size]);
}
