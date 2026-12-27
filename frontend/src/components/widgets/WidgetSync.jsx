import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { useViewerZone } from '../../hooks/useViewerZone';
import { hasWidgets, setWidgetWeeks } from '../../lib/native';
import { peopleToWarm } from '../../lib/offlineCacheWarm';
import { personColor } from '../../utils/personColors';
import { widgetWeek } from '../../utils/widgetWeek';

// Keeps the iPhone's "This week" widget up to date while Huddle is open (lib/native/widgets.js). Mounted once,
// in AppShell; on the web it renders nothing and reads nothing. Not a connectivity branch: the week comes from
// the History this device holds, sets still waiting to sync included, as Trends does.
//
// Everyone this login logs for, up to the six whose History is kept here, the login's own person first: the
// widget shows the first until someone else is picked.
const AFTER_MS = 1500; // a set logged changes History a few times in a row

export default function WidgetSync() {
  return hasWidgets() ? <Weeks /> : null;
}

function Weeks() {
  const { people } = useAuth();
  const { canWritePerson, selfPersonId } = useAccountAccess();
  const [weeks, setWeeks] = useState({}); // by person: their week, or null for one this device can't work out
  const report = useCallback((id, week) => setWeeks((held) => ({ ...held, [id]: week })), []);

  const everyone = people ?? [];
  const shown = peopleToWarm(everyone.filter((p) => canWritePerson(p.id)), { selfPersonId });
  // Never half a household: somebody still loading would vanish from their own widget.
  const ready = shown.every((p) => weeks[p.id] !== undefined);
  const sent = JSON.stringify(
    shown
      .filter((p) => weeks[p.id])
      .map((p) => ({ id: String(p.id), name: p.name, color: personColor(p, everyone.indexOf(p)).hex, ...weeks[p.id] })),
  );
  useEffect(() => {
    if (ready) setWidgetWeeks(JSON.parse(sent));
  }, [ready, sent]);

  return shown.map((p) => <PersonWeek key={p.id} personId={p.id} report={report} />);
}

function PersonWeek({ personId, report }) {
  const { digests, status, historyWindow } = useStatsFromHistory(personId);
  const windowStart = historyWindow?.windowStart ?? null;
  const hiddenSessions = historyWindow?.hiddenSessions ?? 0;
  const zone = useViewerZone();

  useEffect(() => {
    if (status === 'loading') return undefined;
    const timer = setTimeout(() => {
      const range = { zone, now: Date.now(), windowStart, hiddenSessions };
      report(personId, status === 'ready' ? widgetWeek(digests, range) : null);
    }, AFTER_MS);
    return () => clearTimeout(timer);
  }, [personId, digests, status, windowStart, hiddenSessions, zone, report]);

  return null;
}
