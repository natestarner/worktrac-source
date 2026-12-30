import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { listAiConnections } from '../../api/aiConnect';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useWorkoutRunning } from '../../hooks/useWorkoutRunning';
import { planIncludes } from '../../utils/planFeatures';
import AiAppTile from '../shared/AiAppLogo';
import Button from '../shared/Button';
import Card from '../shared/Card';
import IconButton from '../shared/IconButton';
import PlusLock from '../shared/PlusLock';
import { IconClose } from '../shared/icons';
import { dismissAskYourAi, isAskYourAiDismissed } from './askYourAiDismissal';

const APPS = ['claude', 'chatgpt', 'grok'];
const SETUP = '/app/settings/ai';

// That an AI app can answer questions about your training, said where the training is: once, at the end of Trends
// (Nate, 2026-12-30). Until then it was only in App settings, where nobody met it.
//
// Only for the account owner on their own Trends: connecting an app is an adult's decision, and Trends is one
// person's page on a phone the family shares. Only with something to ask about (`exercise`, the first one on the
// page). It goes for good once an app is connected or it is closed, and waits for the server to say none is: a
// household that has set it up is never asked to.
export default function AskYourAi({ personId, exercise, onLeave }) {
  const navigate = useNavigate();
  const { account, client, people } = useAuth();
  const { isOwner } = useAccountAccess();
  const running = useWorkoutRunning();
  const [dismissed, setDismissed] = useState(isAskYourAiDismissed);
  const theirs = isOwner && people?.some((p) => p.isPrimary && String(p.id) === String(personId));
  const wanted = Boolean(client?.aiConnections && theirs && exercise && !dismissed && !running);
  const { data } = useQuery({ queryKey: queryKeys.aiConnections(), queryFn: listAiConnections, enabled: wanted });
  if (!wanted || data?.yours?.length !== 0) return null;

  function setUp() {
    onLeave();
    navigate(SETUP);
  }
  return (
    <Card as="section" size="dense" className="ask-ai" aria-labelledby="ask-ai-title">
      <div className="ask-ai-say">
        <span className="ask-ai-logos">
          {APPS.map((kind) => (
            <AiAppTile key={kind} kind={kind} size={36} />
          ))}
        </span>
        <div>
          <h2 id="ask-ai-title">Use Claude, ChatGPT or Grok?</h2>
          <p>Ask it about your training, like &ldquo;How is my {exercise} coming along?&rdquo;</p>
        </div>
      </div>
      <div className="ask-ai-do">
        {planIncludes(account?.plan, 'AI_CONNECTIONS') ? (
          <Button fullWidth onClick={setUp}>
            Set up
          </Button>
        ) : (
          <PlusLock label="Set up" feature="ai" after={SETUP} onLeave={onLeave} />
        )}
      </div>
      <IconButton
        icon={IconClose}
        label="Hide this card"
        className="ask-ai-x"
        onClick={() => {
          dismissAskYourAi();
          setDismissed(true);
        }}
      />
    </Card>
  );
}
