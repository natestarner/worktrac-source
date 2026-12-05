import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { copyRoutine } from '../../api/routines';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import Modal from '../shared/Modal';
import { cancelButtonStyle } from '../shared/ConfirmDialog';
import Button from '../shared/Button';

export default function CopyRoutineModal({ routine, personId, onClose }) {
  const { people } = useAuth();
  const { showToast } = useUI();
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState([]);
  const { run } = useGatedMutation();

  const hintId = useId();

  // The person whose routine this is comes first, then everyone else: a copy into the same list is
  // how a routine gets a variation without being rebuilt (the server lands it on top, marked
  // "From ..." only when someone else's). Who may RECEIVE a copy is still the server's call
  // (requireWritablePerson on every target).
  const owner = people.find((p) => p.id === personId);
  const listed = owner ? [owner, ...people.filter((p) => p.id !== personId)] : people;

  function toggle(id) {
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  // Tier-3 and NOT idempotent -- a replayed copy would duplicate the routine on every recipient,
  // which is why this is gated rather than durable. Had no error path: a failed copy showed the
  // success toast's absence and nothing else.
  const handleCopy = run(async () => {
    await copyRoutine(personId, routine.id, selectedIds);
    // Invalidate each RECIPIENT's routines so the copy is there the moment you switch to them,
    // not after the 60s staleTime -- the write targets other people's personId-keyed entries.
    selectedIds.forEach((id) => queryClient.invalidateQueries({ queryKey: queryKeys.routines(id) }));
    const names = listed.filter((p) => selectedIds.includes(p.id)).map((p) => p.name);
    showToast(`Copied "${routine.name}" to ${names.join(', ')}`);
    onClose();
  }, {
    offlineMessage: 'Copying a routine needs a connection.',
    errorMessage: "Couldn't copy that routine.",
  });

  return (
    <Modal width={320} onClose={onClose} title={`Copy "${routine.name}" to…`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
        {listed.map((p) => (
          <label
            key={p.id}
            className="copy-routine-person"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {/* Named by the person alone, so the hint below never changes what a checkbox is called. */}
            <input
              type="checkbox"
              checked={selectedIds.includes(p.id)}
              onChange={() => toggle(p.id)}
              aria-label={p.name}
              aria-describedby={p.id === personId ? hintId : undefined}
            />
            <span>
              {p.name}
              {p.id === personId && (
                <span id={hintId} style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 'var(--weight-normal)', color: 'var(--color-muted)' }}>
                  Another copy in this list
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={onClose} style={cancelButtonStyle}>
          Cancel
        </button>
        {/* Disabled until someone is ticked, rather than enabled with an error after the tap. The error
            path pressed the button, which went pending and disabled itself, so focus fell out of the
            dialog and Escape stopped closing it (1.5 test pass, 2026-11-28). */}
        <Button
          onClick={handleCopy}
          disabled={selectedIds.length === 0}
          style={{
            flex: 1,
            padding: 14,
            background: 'var(--color-accent)',
            color: '#fff',
            border: 'none',
            borderRadius: 'var(--radius-md)',
            fontSize: 15,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Copy
        </Button>
      </div>
    </Modal>
  );
}
