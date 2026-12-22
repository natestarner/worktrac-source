import { useAuth } from '../../context/AuthContext';
import { usePlayPeople } from '../timed/playPeople';
import { PERSON_COLOR_GROUPS } from '../../utils/personColors';
import { IconCheck } from './icons';
import OfflineDisabledWrap from './OfflineDisabledWrap';

const COLUMNS = 5;

/**
 * The 18 colors, five across, one row per group. A color somebody else has carries their initial; it can
 * still be picked (a trainer with 30 clients would run out otherwise).
 *
 * @param value    the chosen color's key
 * @param personId whose color this is; nobody's yet when adding a person
 * @param onPick   called with the key tapped
 */
export default function PersonColorGrid({ value, personId, onPick }) {
  const { people } = useAuth();
  const personOf = usePlayPeople();
  const holders = {};
  for (const p of people ?? []) {
    if (String(p.id) !== String(personId)) (holders[personOf(p.id).colorKey] ??= []).push(p);
  }

  return (
    <OfflineDisabledWrap message="Changing a color needs a connection.">
      <fieldset className="color-grid" aria-label="Color">
        {PERSON_COLOR_GROUPS.map((group) =>
          group.map((color, i) => {
            const chosen = color.key === value;
            const others = holders[color.key] ?? [];
            return (
              <button
                key={color.key}
                type="button"
                className={`color-swatch pressable${chosen ? ' color-swatch--on' : ''}`}
                // The short rows leave their fifth place empty, so each group keeps its own row.
                style={{ background: color.hex, gridColumn: (i % COLUMNS) + 1 }}
                aria-label={swatchLabel(color.name, chosen, others)}
                onClick={() => onPick(color.key)}
              >
                {chosen && <IconCheck size={22} />}
                {!chosen && others.length > 0 && (
                  <span className="color-swatch-taken" aria-hidden="true">
                    {personOf(others[0].id).initial}
                  </span>
                )}
              </button>
            );
          }),
        )}
      </fieldset>
    </OfflineDisabledWrap>
  );
}

// "Violet, chosen", "Amber, Max has this", "Amber, Max and 2 more have this".
function swatchLabel(name, chosen, others) {
  if (chosen) return `${name}, chosen`;
  if (others.length === 0) return name;
  if (others.length === 1) return `${name}, ${others[0].name} has this`;
  return `${name}, ${others[0].name} and ${others.length - 1} more have this`;
}
