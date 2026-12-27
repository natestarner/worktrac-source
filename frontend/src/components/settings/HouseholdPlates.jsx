import { useState } from 'react';
import { setHouseholdPlates } from '../../api/account';
import { useAuth } from '../../context/AuthContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { FULL_SET, HOME_GYM_PAIRS, householdPairs, MAX_PAIRS, PLATE_SIZES } from '../../utils/plates';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import SegmentedToggle from '../shared/SegmentedToggle';
import { IconMinus, IconPlus } from '../shared/icons';

// The plates the household owns, for the drawing in How-to: one list for everyone, in the household's unit.
// Shown in App settings and, from an exercise with a bar, inside Customize. Owner only (MANAGE_HOUSEHOLD),
// so the caller doesn't offer it to anyone else.
//
// Changed here and saved together: a home gym's list is six counts, not six settings.
export default function HouseholdPlates({ onSaved }) {
  const { account, refreshPeople } = useAuth();
  const unit = account?.defaultUnit || 'lb';
  const saved = householdPairs(account, unit);
  // What they are changing it to: undefined for nothing yet, null for a full gym set.
  const [draft, setDraft] = useState(undefined);
  const [saving, setSaving] = useState(false);
  const { online, run } = useGatedMutation({ errorMessage: 'Your plates didn’t save. Try again.' });
  const pairs = draft === undefined ? saved : draft;
  const changed = draft !== undefined && !same(draft, saved);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      await setHouseholdPlates(unit, pairs);
      await refreshPeople();
      setDraft(undefined);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  }
  const guardedSave = run(save, { offlineMessage: 'Changing this needs a connection.' });

  return (
    <div className="household-plates">
      <SegmentedToggle
        ariaLabel="Plates to load with"
        fill
        disabled={!online || saving}
        value={pairs ? 'own' : 'gym'}
        // Back to "What we own" brings back what was there, not the starting list.
        onChange={(next) => setDraft(next === 'gym' ? null : (saved ?? HOME_GYM_PAIRS[unit]))}
        options={[
          { value: 'gym', label: 'Full gym set' },
          { value: 'own', label: 'What we own' },
        ]}
      />
      {pairs ? (
        <ul className="plate-rows">
          {PLATE_SIZES[unit].map((size) => (
            <li key={size} className={`plate-row${pairs[size] ? '' : ' plate-row--none'}`}>
              <span className="plate-row-size">
                {size} {unit}
              </span>
              <IconButton
                icon={IconMinus}
                label={`One pair fewer of ${size} ${unit}`}
                disabled={!online || saving || pairs[size] <= 0}
                onClick={() => setDraft({ ...pairs, [size]: pairs[size] - 1 })}
              />
              <span className="plate-row-count" aria-live="polite">
                {pairsText(pairs[size])}
              </span>
              <IconButton
                icon={IconPlus}
                label={`One pair more of ${size} ${unit}`}
                disabled={!online || saving || pairs[size] >= MAX_PAIRS}
                onClick={() => setDraft({ ...pairs, [size]: pairs[size] + 1 })}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="household-plates-note">{FULL_SET[unit]}, as many as it takes.</p>
      )}
      {changed && (
        <Button variant="dark" onClick={guardedSave} disabled={!online} fullWidth>
          Save plates
        </Button>
      )}
    </div>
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
