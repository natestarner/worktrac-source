import { readRestAlertLog, showsRestAlertLog } from '../../lib/native';

// Huddle Lower only: why "Rest's up" did or didn't come (lib/native/restAlertLog.js). Newest first.
export default function RestAlertLog() {
  if (!showsRestAlertLog()) return null;
  const lines = readRestAlertLog().reverse();
  return (
    <div style={{ marginTop: 'var(--space-3)', fontSize: 'var(--text-xs)' }}>
      <div style={{ fontWeight: 700 }}>Rest alerts (test app only)</div>
      {lines.length === 0 && <div>None yet</div>}
      {lines.map(({ at, text }, i) => (
        <div key={`${at}-${i}`}>
          {new Date(at).toLocaleTimeString()} · {text}
        </div>
      ))}
    </div>
  );
}
