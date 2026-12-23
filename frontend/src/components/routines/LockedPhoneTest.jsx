import { useEffect, useState } from 'react';
import { useTimedPlay } from '../../context/TimedPlayContext';
import {
  beatLockedPhoneTest,
  canRunLockedPhoneTest,
  lockedPhoneTestResults,
  startLockedPhoneTest,
  stopLockedPhoneTest,
} from '../../lib/native';

// ⚠️ A TEST, Huddle Lower only, removed before this branch merges. With the switch on, a playing routine
// holds an iPhone workout session; the card on the Routines tab says what kept running while locked.
const KEY = 'huddle.lockedPhoneTest';
const isOn = () => localStorage.getItem(KEY) === '1';

/** Mounted in AppShell: runs the test while a routine plays. */
export function LockedPhoneTestRunner() {
  const { isPlaying } = useTimedPlay();
  useEffect(() => {
    if (!canRunLockedPhoneTest() || !isPlaying) return undefined;
    // The heartbeat runs with the switch off too: that is the comparison.
    const id = setInterval(beatLockedPhoneTest, 1000);
    if (isOn()) startLockedPhoneTest().then((session) => localStorage.setItem(`${KEY}.session`, session ?? ''));
    return () => {
      clearInterval(id);
      stopLockedPhoneTest();
    };
  }, [isPlaying]);
  return null;
}

/** The card on the Routines tab. */
export function LockedPhoneTestCard() {
  const [on, setOn] = useState(isOn);
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (!canRunLockedPhoneTest()) return undefined;
    const read = () => lockedPhoneTestResults().then(setResults);
    read();
    const id = setInterval(read, 3000);
    return () => clearInterval(id);
  }, []);
  if (!canRunLockedPhoneTest()) return null;
  return (
    <div className="card" style={{ marginBottom: 16, padding: 16 }}>
      <strong>Locked-phone test</strong>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '10px 0' }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            localStorage.setItem(KEY, e.target.checked ? '1' : '0');
            setOn(e.target.checked);
          }}
        />
        Run a workout session with the next routine
      </label>
      {results.map((r) => (
        <p key={r.began} style={{ margin: '8px 0 0', fontSize: 14 }}>
          <strong>{r.pageGap < 5 ? 'Huddle kept running' : `Huddle stopped for ${Math.round(r.pageGap)}s`}</strong>
          <br />
          {new Date(r.began * 1000).toLocaleTimeString()} · away {Math.round(r.seconds)}s · {r.locked ? 'locked' : 'not locked'}
          {' · '}workout {r.session}
          <br />
          page {r.pageBeats} beats, app {r.appBeats} beats (longest gap {Math.round(r.appGap)}s) · card changed {r.cardChanges}×
        </p>
      ))}
    </div>
  );
}
