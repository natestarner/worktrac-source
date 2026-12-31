import { useState } from 'react';
import { remindClient } from '../../api/reminders';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import Button from '../shared/Button';
import HuddleMark from '../shared/HuddleMark';
import Modal from '../shared/Modal';

// The roster's reminder: shows the trainer exactly what the client will get, then sends it. A step
// rather than a one-tap send because it reaches another person and can't be taken back, and the bell
// that opens it sits in a list people scroll with a thumb.
//
// ⚠️ The two lines are ClientReminderDelivery.messageFor's. Change both together.
export default function RemindClientModal({ client, onClose, onSent }) {
  const { people } = useAuth();
  const { showToast } = useUI();
  const { selfPersonId } = useAccountAccess();
  const { run } = useGatedMutation();
  const [refusal, setRefusal] = useState(null);

  // The server signs it with the signed-in login's own person: the owner is the primary person, and an
  // assistant is their own.
  const sender = people?.find((p) => (selfPersonId == null ? p.isPrimary : String(p.id) === String(selfPersonId)));

  const handleSend = run(async () => {
    setRefusal(null);
    await remindClient(client.personId);
    showToast(`Reminder sent to ${client.personName}`);
    onSent(client.personId);
    onClose();
  }, {
    offlineMessage: 'Sending a reminder needs a connection.',
    errorMessage: "Couldn't send that reminder.",
    showServerMessage: true,
    onError: setRefusal, // in the sheet: a toast is under the dimmed page
  });

  return (
    <Modal width={360} onClose={onClose} title={`Remind ${client.personName}?`}>
      <div className="reminder-preview">
        <span className="reminder-preview-mark">
          <HuddleMark size={26} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="reminder-preview-title">{sender?.name ?? 'Your trainer'} sent you a reminder</div>
          <div className="reminder-preview-body">Ready for a workout? Open Huddle to get started.</div>
        </div>
      </div>
      <p className="reminder-note">
        It goes to their iPhone if they allow notifications from Huddle, or to their email. You can send one a day.
      </p>
      {refusal && <p role="alert" className="reminder-note" style={{ color: 'var(--color-danger)' }}>{refusal}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <Button variant="quiet" onClick={onClose} style={{ flex: '1 1 auto' }}>Cancel</Button>
        <Button variant="primary" onClick={handleSend} style={{ flex: '1 1 auto' }}>Send reminder</Button>
      </div>
    </Modal>
  );
}
