import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useTimedPlay } from '../../context/TimedPlayContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { isOfflineError } from '../../api/client';
import { queryKeys } from '../../api/queryKeys';
import { getRoutineGroup } from '../../api/routineGroups';
import { clockOffset } from '../../lib/groupRunSync';
import { syncPushRegistration } from '../../lib/native';
import { groupKeyOf } from '../../utils/groupRun';
import { REVIEW } from '../../utils/timedPlay';
import { PLAY_PATH } from './playRoutes';
import { formatTime } from '../../utils/datetime';
import Button from '../shared/Button';
import Card from '../shared/Card';
import Spinner from '../shared/Spinner';

// Following a family routine on your own phone (phase 6): where an invitation's push or email, and
// a routine's Join button, all land (`/app/follow/<group>?person=<id>`). It reads the group as it is
// now and, if it is still going, joins it as the person and opens the player in step. ONE way in, so
// an invitation and Join can never behave differently.
//
// ⚠️ Online-only, like every follow-along exchange: there is nothing on the device to follow until
// the starter's phone has been heard from. A read that could not reach Huddle says so and offers
// Try again; only a definitive 404 says the routine is not running (resilience.md's register,
// "Following a family routine"). Reporting a group we could not CHECK as over would send someone
// away from a routine still going in the next room.
export default function FollowPage() {
  const { groupKey = '' } = useParams();
  const [searchParams] = useSearchParams();
  const { people } = useAuth();
  const { canWritePerson, selfPersonId } = useAccountAccess();
  const { selectPerson } = useAppState();
  const play = useTimedPlay();
  const joined = useRef(false);
  // What following answered, if it did not open the player ('unreadable': a newer build's run).
  const [refused, setRefused] = useState(null);

  // Who follows: the person the invitation names, if this login may log for them; else this login's
  // own person; else the first person it may log for.
  const writable = (people ?? []).filter((p) => canWritePerson(p.id));
  const named = searchParams.get('person');
  const personId =
    writable.find((p) => String(p.id) === named)?.id ??
    writable.find((p) => String(p.id) === String(selfPersonId))?.id ??
    writable[0]?.id ??
    null;

  const lookup = useQuery({
    queryKey: queryKeys.routineGroup(groupKey),
    queryFn: async () => {
      const sentAt = Date.now();
      const view = await getRoutineGroup(groupKey);
      return { view, offset: clockOffset(view, sentAt, Date.now()) };
    },
    enabled: !!groupKey,
    // A 404 is final; anything else is the connection, and Try again retries.
    retry: (count, error) => isOfflineError(error) && count < 2,
    // Only ever as fresh as this visit: never kept for a later one, where a restored copy would
    // follow a routine as it was.
    staleTime: 0,
    gcTime: 0,
  });

  const view = lookup.data?.view;
  const running = view && view.status === 'playing' && !view.endedAt;
  const thisDevicesRun = play.run && groupKeyOf(play.run) === groupKey;
  // One run per device: another routine playing, or waiting for its review, has to finish first.
  const otherRun = !!play.run && !thisDevicesRun;
  // Came here from this group's own review ("Back to the routine" after Leave): when there is no
  // routine to go back to, the way out is that review, never Routines, which would leave it behind.
  const ownReview = thisDevicesRun && play.run.status === REVIEW;
  const navigate = useNavigate();
  const toReview = () => navigate(PLAY_PATH, { replace: true });

  useEffect(() => {
    if (joined.current || !running || personId == null || otherRun || !play.ready) return;
    joined.current = true;
    selectPerson(personId);
    // The invitation for the next family routine comes as a push, once iOS has said yes.
    syncPushRegistration({ ask: true });
    const answer = play.follow({ view, personId, offset: lookup.data.offset });
    if (answer !== 'joined') setRefused(answer);
  }, [running, personId, otherRun, play, view, lookup.data, selectPerson]);

  if (!groupKey) return <Navigate to="/app/routines" replace />;

  if (refused === 'unreadable') {
    return (
      <Frame title="Update Huddle to follow along">
        <p className="follow-note">{view?.starterName ?? 'Someone'} started this routine on a newer version of Huddle.</p>
        <RoutinesLink />
      </Frame>
    );
  }
  // A lookup paused with no answer (offline, or Offline mode) would wait for the connection forever
  // behind "Joining the routine…" (Duet, Dec 17: ~50s); it is a read that could not reach Huddle.
  const unreachableNow = lookup.isPending && lookup.fetchStatus === 'paused';
  if (!unreachableNow && (lookup.isPending || (running && !otherRun && personId != null && !refused))) {
    return (
      <Frame>
        <Spinner />
        <p className="follow-note">Joining the routine…</p>
      </Frame>
    );
  }
  if (lookup.isError || unreachableNow) {
    const unreachable = unreachableNow || isOfflineError(lookup.error);
    return (
      <Frame title={unreachable ? 'Couldn’t reach Huddle' : 'This routine isn’t running'}>
        <p className="follow-note">
          {unreachable
            ? 'Following along needs a connection. Check it, then try again.'
            : 'It may have finished, or the link is from another household.'}
        </p>
        {unreachable ? (
          <>
            <Button variant="primary" fullWidth onClick={() => lookup.refetch()}>
              Try again
            </Button>
            {ownReview && (
              <Button variant="secondary" fullWidth onClick={toReview} style={{ marginTop: 'var(--space-3)' }}>
                Back to your review
              </Button>
            )}
          </>
        ) : (
          <WayOut ownReview={ownReview} toReview={toReview} />
        )}
      </Frame>
    );
  }
  if (!running) {
    const at = view.endedAt ? formatTime(view.endedAt) : null;
    return (
      <Frame title={`${view.routineName ?? 'The routine'} has finished`}>
        <p className="follow-note">
          {view.starterName ?? 'Someone'} finished it{at ? ` at ${at}` : ''}.
        </p>
        <WayOut ownReview={ownReview} toReview={toReview} />
      </Frame>
    );
  }
  if (personId == null) {
    return (
      <Frame title={`Follow ${view.routineName ?? 'the routine'}`}>
        <p className="follow-note">This login can’t log workouts for anyone in the household.</p>
        <RoutinesLink />
      </Frame>
    );
  }
  const other = play.run.routineName ?? 'A routine';
  return (
    <Frame title="You’re in another routine">
      <p className="follow-note">
        {play.run.status === 'playing'
          ? `${other} is playing on this phone. End it before following ${view.starterName ?? 'someone'}’s ${view.routineName ?? 'routine'}.`
          : `${other} is waiting for its review on this phone. Save or discard it before following ${view.starterName ?? 'someone'}’s ${view.routineName ?? 'routine'}.`}
      </p>
      <Button variant="primary" fullWidth onClick={play.openPlayer}>
        Open {play.run.routineName ?? 'the routine'}
      </Button>
    </Frame>
  );
}

function Frame({ title, children }) {
  return (
    <section className="follow-page" aria-label="Follow along">
      <Card>
        {title && <h1 className="follow-title">{title}</h1>}
        {children}
      </Card>
    </section>
  );
}

function WayOut({ ownReview, toReview }) {
  if (!ownReview) return <RoutinesLink />;
  return (
    <Button variant="primary" fullWidth onClick={toReview}>
      Back to your review
    </Button>
  );
}

function RoutinesLink() {
  return (
    <Link to="/app/routines" className="follow-link">
      Go to Routines
    </Link>
  );
}
