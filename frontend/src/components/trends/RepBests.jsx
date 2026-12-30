import Card from '../shared/Card';
import { formatDay } from '../../utils/dateRange';
import { toLocalDateStr } from '../../utils/datetime';
import { formatDecimal } from '../../utils/formatSet';
import { displayWeight } from '../../utils/formulas';

// "What should I load for 8?": the heaviest set at each rep count (utils/exerciseProgress.js#bestAtEachRepCount).
//
// ⚠️ Its two ends repeat "Heaviest weight" and "Most reps in a set" from the records above, and it stays anyway: a
// table like it shipped and was dropped in August 2026, and Nate, told both, wanted this one (2026-12-26). The ones in
// between are said nowhere else, which is why it needs three to show.
export default function RepBests({ bests, unit, period = null, onOpenDates }) {
  if (!bests) return null;
  return (
    <Card as="section" flush className="trends-list" data-testid="rep-bests">
      <div className="trends-card-head">
        <h2 className="trends-card-title">
          Best at each rep count ({unit}){period && <> &middot; {period}</>}
        </h2>
      </div>
      <ul className="rep-bests">
        {bests.map(({ reps, weightLb, startedAt }) => {
          const date = toLocalDateStr(startedAt);
          return (
            <li key={reps}>
              <button type="button" className="pressable pressable-subtle" onClick={() => onOpenDates({ from: date, to: date })}>
                <span>
                  {reps} {reps === 1 ? 'rep' : 'reps'}
                </span>{' '}
                <b>{formatDecimal(displayWeight(weightLb, unit))}</b> <span>{formatDay(date, { month: 'short', day: 'numeric' })}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
