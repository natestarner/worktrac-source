import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { useOfflinePin } from '../../hooks/useOfflinePin';
import { useConnectionTrouble } from '../../hooks/useConnectionTrouble';
import { pinOffline } from '../../lib/offlineMode';
import Button from './Button';

// The gap navigator.onLine can't see: gym wifi behind a captive portal, a dead upstream, or
// flaky cellular all report "online" while every request actually times out. api/client.js feeds
// every request's outcome to reachabilityMonitor; after a few consecutive failures with the
// browser still claiming to be online, this suggests the one fix automatic detection can't reach
// for -- switching to offline mode by hand, so writes queue safely instead of hanging. Hidden the
// instant the user acts (pinned) or a request actually succeeds (trouble clears).
export default function ConnectionTroubleBanner() {
  const online = useOnlineStatus();
  const pinned = useOfflinePin();
  const trouble = useConnectionTrouble();

  if (!trouble || !online || pinned) return null;

  return (
    <div role="status" aria-live="polite" className="status-bar status-bar--warning">
      <span className="status-bar-dot" aria-hidden="true" />
      <span className="status-bar-text">
        <b>Having trouble connecting</b>
      </span>
      <Button onClick={() => pinOffline()} className="status-bar-action">
        Go offline
      </Button>
    </div>
  );
}
