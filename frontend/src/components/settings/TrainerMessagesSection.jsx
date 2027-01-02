import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { setTrainerMessages } from '../../api/reminders';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useTrainerMessages } from '../../hooks/useTrainerMessages';
import { accountVocab } from '../../utils/accountVocab';
import Card from '../shared/Card';
import Skeleton from '../shared/Skeleton';
import Switch from '../shared/Switch';

// The client's own off switch for what a trainer can send them (ClientReminderService). Their login's
// alone: the server takes no person id, so neither the trainer nor an assistant can turn it back on.
export default function TrainerMessagesSection() {
  const { account } = useAuth();
  const vocab = accountVocab(account?.vocab);
  const queryClient = useQueryClient();
  const { online, run } = useGatedMutation();
  const { data, isError } = useTrainerMessages(true);
  const [pending, setPending] = useState(false);

  const change = run(
    async (on) => {
      setPending(true);
      try {
        queryClient.setQueryData(queryKeys.trainerMessages(), await setTrainerMessages(on));
      } finally {
        setPending(false);
      }
    },
    { offlineMessage: 'Changing this needs a connection.', errorMessage: "Couldn't change that setting." },
  );

  return (
    <Card size="dense">
      <div className="settings-switch-row">
        <span className="settings-switch-label">Reminders</span>
        {data ? (
          <Switch
            label="Reminders"
            checked={data.on}
            onChange={change}
            disabled={pending || !online}
            pending={pending}
            title={online ? undefined : 'Changing this needs a connection.'}
          />
        ) : (
          !isError && <Skeleton width={52} height={32} radius={999} />
        )}
      </div>
      {!data && isError && <p className="reminder-note">Couldn&rsquo;t load this. Check your connection and try again.</p>}
      <div style={{ fontSize: 14, color: 'var(--color-muted)' }}>
        Your {vocab.owner} can remind you to work out, and tell you when there&rsquo;s a new routine or
        program on your list. They arrive as a notification, or an email if you don&rsquo;t get those. Turn this off to get
        neither. Your {vocab.owner} will see that it&rsquo;s off.
      </div>
    </Card>
  );
}
