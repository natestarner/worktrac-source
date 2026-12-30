import Button from './Button';
import OfflineDisabledWrap from './OfflineDisabledWrap';

// "Who else trains with you?" at the end of a workout, one quiet line (Nate, 2026-12-30). Whether it is due, and what
// answers it: hooks/useHouseholdAsk.js.
export default function AddPersonRow({ onAdd }) {
  return (
    <div className="finish-row">
      <span className="finish-row-ask">Who else trains with you?</span>
      <OfflineDisabledWrap explain message="Adding a person needs a connection.">
        <Button variant="ghost" onClick={onAdd}>
          Add a person
        </Button>
      </OfflineDisabledWrap>
    </div>
  );
}
