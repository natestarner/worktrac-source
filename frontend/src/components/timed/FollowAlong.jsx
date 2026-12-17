import Button from '../shared/Button';
import {
  STARTER_SILENT_MS,
  followerLines,
  followerStatusText,
  runningForText,
  starterSilenceMs,
} from '../../utils/groupRun';

// Following a family routine on your own phone (phase 6): the player's two extra parts. The rules
// (what each line says, when the starter counts as gone) are utils/groupRun.js's; these only draw.

// A FOLLOWING phone, where the controls would be: who runs the clock and what it waits for, and the
// one thing this phone can do, Leave (Nate, Dec 14: "we should make that obvious"). Once the
// starter's phone has been quiet for a minute it offers to run the rest here.
export function FollowerControls({ play, view, now }) {
  const { run, group } = play;
  const starter = run.group?.starterName;
  const silentMs = starterSilenceMs(group.view, { heardAt: group.heardAt, now, since: run.group?.followedAt ?? now });
  const gone = silentMs > STARTER_SILENT_MS;
  return (
    <div className="player-follow" role="status">
      {gone ? (
        <>
          <p className="player-follow-text">Lost touch with {starter || 'the starter'}’s phone</p>
          <p className="player-follow-note">Your timer is still going. You can run the rest yourself.</p>
          <Button variant="primary" onClick={play.continueOnOwn}>
            Continue on your own
          </Button>
        </>
      ) : (
        <>
          <p className="player-follow-text">{followerStatusText(view, starter)}</p>
          <p className="player-follow-note">Leave anytime. You’ll go to your own review.</p>
        </>
      )}
    </div>
  );
}

// The STARTER's phone: who joined on their own phone and where they are. Nothing when nobody has.
export function StarterPresence({ play, now, personOf }) {
  const { run, group } = play;
  if (!group?.view) return null;
  const lines = followerLines(group.view, run, { heardAt: group.heardAt, now, nameOf: (id) => personOf(id).name });
  if (lines.length === 0) return null;
  const heading = runningForText(lines);
  return (
    <section className="player-presence" aria-label="On their own phones">
      {heading && <p className="player-presence-head">{heading}</p>}
      <ul className="player-presence-list">
        {lines.map((line) => (
          <li key={line.personId} className={`player-presence-row player-presence-row--${line.text === 'Not connected' ? 'away' : line.state}`}>
            {/* "On Sam's phone · Step 3" names them already; "Not connected" and "Left at step 4" don't. */}
            {line.text.includes(line.name) ? line.text : `${line.name} · ${line.text}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
