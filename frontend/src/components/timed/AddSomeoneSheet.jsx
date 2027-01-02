import Button from '../shared/Button';
import Modal from '../shared/Modal';
import { useCanJoin, useJoinRun } from './useJoinRun';

// "Add someone" in the timed player: whoever could still join, and one tap brings them in. From a person's own
// sheet when several are in, and from the routine's list for somebody who started a family routine alone
// (Nate, 2027-01-01). The clock keeps running.
export default function AddSomeoneSheet({ onClose }) {
  const canJoin = useCanJoin();
  const join = useJoinRun();
  return (
    <Modal title="Add someone" onClose={onClose} align="bottom" width={480} initialFocus="dialog">
      <ul className="player-people">
        {canJoin.map((p) => (
          <li key={p.id}>
            <span>{p.name}</span>
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Bring ${p.name} in`}
              onClick={() => {
                join(p.id);
                onClose();
              }}
            >
              Join
            </Button>
          </li>
        ))}
      </ul>
      <p className="player-people-hint">Joining counts from the step on screen.</p>
    </Modal>
  );
}
