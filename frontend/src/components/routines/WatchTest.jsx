import { useEffect, useState } from 'react';
import { getAuthToken } from '../../api/client';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useExercises } from '../../hooks/useExercises';
import { canRunWatchTest, clearWatchTest, setUpWatchTest, watchTestResults } from '../../lib/native';

// ⚠️ A TEST, Huddle Lower only, removed before this branch merges. Sets tapped on the Watch are saved by the
// iPhone's native code; the card on the Routines tab says when each arrived and when Huddle had it.
const KEY = 'huddle.watchTest';
const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
};

/** Mounted in AppShell: keeps the native copy of the sign-in current, and removes it at sign-out. */
export function WatchTestRunner() {
  useEffect(() => {
    if (!canRunWatchTest()) return undefined;
    const target = read();
    if (target) setUpWatchTest(target);
    return () => {
      if (!getAuthToken()) clearWatchTest();
    };
  }, []);
  return null;
}

const clock = (seconds) => new Date(seconds * 1000).toLocaleTimeString();
const after = (from, to) => `${Math.max(0, to - from).toFixed(1)}s`;

function describe(set) {
  if (set.savedAt) {
    return `in Huddle after ${after(set.tappedAt, set.savedAt)}, ${set.savedBy}${set.savedLocked ? ', still locked' : ''}`;
  }
  if (set.refused) return set.note;
  return `on this iPhone, not in Huddle yet${set.note ? `: ${set.note}` : ''}`;
}

/** The card on the Routines tab. */
export function WatchTestCard() {
  const { activePersonId } = useAppState();
  const { people } = useAuth();
  const { exercises } = useExercises();
  const [target, setTarget] = useState(read);
  const [error, setError] = useState(null);
  const [{ sets, watchAppInstalled }, setResults] = useState({ sets: [], watchAppInstalled: false });
  useEffect(() => {
    if (!canRunWatchTest()) return undefined;
    const refresh = () => watchTestResults().then(setResults);
    refresh();
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, []);
  if (!canRunWatchTest()) return null;

  const person = people?.find((p) => p.id === activePersonId);
  // The set's number goes in as its reps, so only an exercise counted in reps will do.
  const exercise = exercises.find((e) => typeof e.id === 'number' && (e.trackingType || 'strength') === 'strength');
  const turnOn = async () => {
    const next = { personId: activePersonId, exerciseId: exercise.id, label: `${person?.name ?? 'you'}, ${exercise.name}` };
    const problem = await setUpWatchTest(next);
    setError(problem);
    if (problem) return;
    localStorage.setItem(KEY, JSON.stringify(next));
    setTarget(next);
  };
  const turnOff = () => {
    localStorage.removeItem(KEY);
    setTarget(null);
    clearWatchTest();
  };
  return (
    <div className="card" style={{ marginBottom: 16, padding: 16 }}>
      <strong>Watch test</strong>
      <p style={{ margin: '8px 0', fontSize: 14 }}>
        {target
          ? `On. Each tap on the Watch logs a set for ${target.label}. Set 5 has 5 reps, and so on.`
          : 'Off. Turn it on, then open Huddle Lower on your Watch.'}
        {' '}
        {watchAppInstalled ? 'The Watch app is installed.' : 'The Watch app isn’t installed yet.'}
      </p>
      <button type="button" onClick={target ? turnOff : turnOn} disabled={!target && (!exercise || !person)}>
        {target ? 'Turn off' : `Turn on for ${person?.name ?? 'you'}`}
      </button>
      {error && <p style={{ margin: '8px 0 0', fontSize: 14 }}>{error}</p>}
      {[...sets].reverse().slice(0, 40).map((set) => (
        <p key={set.key} style={{ margin: '8px 0 0', fontSize: 14 }}>
          <strong>Set {set.number}</strong> {describe(set)}
          <br />
          {clock(set.tappedAt)} · reached the iPhone after {after(set.tappedAt, set.receivedAt)} ({set.route}) ·{' '}
          {set.locked ? 'locked' : 'not locked'} · app {set.processAge < 5 ? 'started by the Watch' : set.appState}
        </p>
      ))}
    </div>
  );
}
