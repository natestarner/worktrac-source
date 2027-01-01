import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { copyRoutine } from '../../api/routines';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import Modal from '../shared/Modal';
import LongName from '../shared/LongName';
import PersonCircle from '../shared/PersonCircle';
import { cancelButtonStyle } from '../shared/ConfirmDialog';
import Button from '../shared/Button';
import Switch from '../shared/Switch';
import { listRoster } from '../../api/roster';
import { planIncludes } from '../../utils/planFeatures';

export default function CopyRoutineModal({ routine, personId, onClose }) {
  const { people, account } = useAuth();
  const { showToast } = useUI();
  const { canWritePerson, selfPersonId } = useAccountAccess();
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState([]);
  const { run } = useGatedMutation();

  const hintId = useId();

  // Pro: tell each client who has their own login that a routine arrived. On unless switched off, since
  // a program nobody knows about is the usual reason it isn't started. Who has a login comes from the
  // roster (as does who turned these off), which a trainer's device already holds (offlineCacheWarm). Without it the switch isn't
  // offered, and nobody is told anything the trainer didn't see.
  const [letThemKnow, setLetThemKnow] = useState(true);
  const canRemind = planIncludes(account?.plan, 'CLIENT_REMINDERS');
  const { data: roster } = useQuery({
    queryKey: queryKeys.roster(undefined),
    queryFn: () => listRoster(),
    enabled: canRemind,
  });
  const ownerPersonId = people.find((p) => p.isPrimary)?.id;
  const isMe = (id) => String(id) === String(selfPersonId ?? ownerPersonId);
  const canBeTold = canRemind && selectedIds.some((id) => !isMe(id)
    && roster?.some((entry) => entry.personId === id && entry.hasLogin && !entry.remindersOff));

  // The person whose routine this is comes first, then everyone else: a copy into the same list is
  // how a routine gets a variation without being rebuilt (the server lands it on top, marked
  // "From ..." only when someone else's). Only people this login may write for: the server refuses the rest
  // (requireWritablePerson on every target), and Copy then seemed to do nothing (Nate, 2027-01-01).
  const may = people.filter((p) => canWritePerson(p.id));
  const listed = [...may.filter((p) => p.id === personId), ...may.filter((p) => p.id !== personId)];

  // Their targets come from this one's (RoutineTargets.copyOnto), so it says so: "Weights are never shared" is about links.
  const hasWeights = routine.exercises?.some((step) => step.targetWeight != null || step.targetSets?.some((set) => set.targetWeight != null));
  const givesTargets = hasWeights && selectedIds.some((id) => id !== personId);

  function toggle(id) {
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  // Tier-3 and NOT idempotent -- a replayed copy would duplicate the routine on every recipient,
  // which is why this is gated rather than durable. Had no error path: a failed copy showed the
  // success toast's absence and nothing else.
  const handleCopy = run(async () => {
    await copyRoutine(personId, routine.id, selectedIds, { letThemKnow: canBeTold && letThemKnow });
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
            // "Who's doing this?" draws its people the same way.
            className="who-picker-person pressable"
          >
            {/* Named by the person alone, so the hint below never changes what a checkbox is called. */}
            <input
              type="checkbox"
              className="pick-circle"
              checked={selectedIds.includes(p.id)}
              onChange={() => toggle(p.id)}
              aria-label={p.name}
              aria-describedby={p.id === personId ? hintId : undefined}
            />
            <PersonCircle personId={p.id} size={30} />
            <span className="who-picker-name">
              <LongName name={p.name} />
              {p.id === personId && (
                <span id={hintId} className="who-picker-hint">
                  {routine.programId == null ? 'Another copy in this list' : 'A copy on the Routines tab'}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
      {givesTargets && <p className="field-why">Your target weights are copied too. They can change them.</p>}
      {canBeTold && (
        <div className="copy-routine-notify">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--weight-semibold)' }}>Let them know</div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>
              A notification, or an email if they don&rsquo;t get those
            </div>
          </div>
          <Switch checked={letThemKnow} onChange={setLetThemKnow} label="Let them know" />
        </div>
      )}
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
