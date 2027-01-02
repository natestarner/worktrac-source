import Button from '../shared/Button';
import {
  STARTER_SILENT_MS,
  followerLines,
  followerStatusText,
  starterGoneNote,
  starterQuietText,
  starterSilenceMs,
} from '../../utils/groupRun';

// Following a family routine on your own phone (phase 6): the player's two extra parts. The rules
// (what each line says, when the starter counts as gone) are utils/groupRun.js's; these only draw.

// A FOLLOWING phone, where the controls would be: who runs the clock and what it waits for, and the
// one thing this phone can do, Leave (Nate, Dec 14: "we should make that obvious"). After a few
// seconds with nothing from the starter's phone it says so (its timer carries on regardless, unless
// it is paused), and
// once that has lasted a minute it offers to run the rest here.
export function FollowerControls({ play, view, now }) {
  const { run, group } = play;
  const starter = run.group?.starterName;
  const silentMs = starterSilenceMs(group.view, { heardAt: group.heardAt, now, since: run.group?.followedAt ?? now });
  const gone = silentMs > STARTER_SILENT_MS;
  const paused = !!view?.paused;
  const quiet = starterQuietText(silentMs, starter, { paused });
  return (
    <div className="player-follow" role="status">
      {gone ? (
        <>
          <p className="player-follow-text">Lost touch with {starter || 'the starter'}’s phone</p>
          <p className="player-follow-note">{starterGoneNote({ paused })}</p>
          <Button variant="primary" onClick={play.continueOnOwn}>
            Continue on your own
          </Button>
        </>
      ) : (
        <>
          <p className="player-follow-text">{followerStatusText(view, starter)}</p>
          <p className="player-follow-note">{quiet ?? 'Leave anytime. You’ll go to your own last page.'}</p>
        </>
      )}
    </div>
  );
}

// The STARTER's phone, under the names: who was invited, who joined on their own phone, and where each
// one is. No line above them: "You're running this for Max" left out everyone else in the run (Nate, Dec 22).
// Nothing when the group knows nobody. Only ever on the phone that started the run: a phone that went
// its own way runs its own clock but is not the starter, and listed itself ("On Max's phone" on Max's
// phone; Duet, Dec 16).
export function StarterPresence({ play, now, personOf }) {
  const { run, group } = play;
  if (play.role !== 'starter' || !group?.view) return null;
  const lines = followerLines(group.view, run, { heardAt: group.heardAt, now, nameOf: (id) => personOf(id).name });
  if (lines.length === 0) return null;
  return (
    <section className="player-presence" aria-label="On their own phones">
      <ul className="player-presence-list">
        {lines.map((line) => (
          <li key={line.personId} className={`player-presence-row player-presence-row--${rowTone(line)}`}>
            {/* "On Sam's phone · Step 3" names them already; the others don't. */}
            {line.text.includes(line.name) ? line.text : `${line.name} · ${line.text}`}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Whether somebody is along on their own phone, at this one's clock.
export const hasFollower = ({ role, group }) =>
  role === 'starter' && group?.view?.members?.some((m) => m.joinedAt && m.followState === 'following') === true;

// The row's colour, for its dot: in step, on their own, or not here (invited, left, not connected).
function rowTone(line) {
  if (line.text === 'Not connected') return 'away';
  if (line.state === 'following') return 'following';
  if (line.state === 'own' || line.text === 'Finished on their own') return 'own';
  return 'away';
}
