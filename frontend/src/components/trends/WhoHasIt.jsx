import { formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import Card from '../shared/Card';

// Who else has this routine and when each last did it (hooks/useWhoHasIt.js). On the routine's page only, never on
// Trends itself, which is about one person.
//
// Never read here with no way to fetch it, it says so, but only to a household of more than one (`shared`): alone,
// there is nobody to miss.
export default function WhoHasIt({ others, unavailable, shared }) {
  const unknown = unavailable && shared;
  if (others.length === 0 && !unknown) return null;
  return (
    <Card as="section" flush className="trends-list who-has-it" aria-label="Who has it">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Who has it</h2>
      </div>
      {unknown ? (
        <p className="trends-sheet-note">This needs a connection the first time.</p>
      ) : (
        <ul>
          {others.map((o) => (
            <li key={o.personId}>
              <span className="trends-row-name">{o.name}</span>
              <span className="trends-row-detail">{lastTime(o)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function lastTime({ lastDoneAt, exercisesDone, exercises }) {
  if (!lastDoneAt) return 'Not done yet';
  const day = formatDateLabel(toLocalDateStr(lastDoneAt));
  return exercisesDone == null ? day : `${day} · ${exercisesDone} of ${exercises} exercises`;
}
