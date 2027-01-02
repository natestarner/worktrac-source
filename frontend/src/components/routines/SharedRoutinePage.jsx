import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { useSharedRoutine } from '../../hooks/useSharedRoutine';
import { refreshExerciseLists } from '../../hooks/useExercises';
import { refreshRoutineLists, useRoutines } from '../../hooks/useRoutines';
import { queryKeys } from '../../api/queryKeys';
import { addSharedRoutine } from '../../api/shared';
import { clearOnboardingPending } from '../../lib/onboardingPending';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconLock, IconPlay } from '../shared/icons';
import { LOG_PATH } from '../log/searchRoute';
import { PageBody } from './RoutinePage';
import { CoverLogo, LinkTrouble, PublicPage, ReportSharedLink, SignUpBar, WhatIsHuddle } from './SharedLink';
import { RoutineUpdateSheet } from './RoutineUpdate';
import { routinePagePath, ROUTINES_PATH, sharedRoutinePath } from './routineRoutes';
import { leaveCover } from './addedMotion';
import { isCopyOf, routineFromShared } from './sharedRoutine';
import { shareWithEveryone } from './shareWithEveryone';
import { useRoutineStart } from './useRoutineStart';
import { routineAsDone } from '../../utils/stepAlternatives';
import { isTimedRoutine } from '../../utils/timedSteps';

const NEEDS_CONNECTION = 'Saving a routine needs a connection.';

// A shared routine (Duet loop 2): the routine page's look, "Shared by Pat S.", and the way to get your
// own copy. One page, two doors:
//   /r/:code           the link people are sent. Signed out it stands on its own (no tab bar) with
//                      Sign up / Sign in, which bring you back here (lib/afterSignIn.js). Signed in, it
//                      becomes /app/shared/:code.
//   /app/shared/:code  the same page inside the app, with the tab bar and Back; Explore's cards open it.
//
// Nothing of the sharer's is shown beyond the routine itself (SharedRoutineDto). An off or unknown link
// is "This link isn't active", never an error; too many opens is "try again in a minute"; a link never
// read on this device with no connection says it needs one (useSharedRoutine, keyed on the read).
export default function SharedRoutinePage({ inApp = false }) {
  const { code } = useParams();
  const { status } = useAuth();
  const signedIn = status === 'authenticated';

  if (!inApp && signedIn) return <Navigate to={sharedRoutinePath(code)} replace />;
  return inApp ? <InAppSharedRoutine code={code} /> : <PublicPage><SharedRoutine code={code} signedIn={false} /></PublicPage>;
}

function InAppSharedRoutine({ code }) {
  // Opened from the Log page's shelf (log/ReadyMadeShelf.jsx), or from Explore or a link.
  const from = useLocation().state?.from;
  const fromLog = from === 'log';
  const goBack = useGoBack(fromLog ? LOG_PATH : ROUTINES_PATH);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [code]);
  return (
    <div className="routine-page">
      <BackLink onClick={goBack}>&larr; {{ log: 'Log', explore: 'Explore' }[from] ?? 'Routines'}</BackLink>
      <SharedRoutine code={code} signedIn />
    </div>
  );
}

// The tab names the routine once it has loaded (round 1: it read "Huddle · Huddle"). The shell adds no
// title or heading of its own here (screenTitle.js's OWN_HEADING): PageBody's <h1> is the name.
function SharedRoutine({ code, signedIn }) {
  const { routine: shared } = useSharedRoutine(code);
  return (
    <>
      <title>{`${shared?.name || 'Shared routine'} · Huddle`}</title>
      <SharedRoutineBody code={code} signedIn={signedIn} />
    </>
  );
}

function SharedRoutineBody({ code, signedIn }) {
  const { routine: shared, ...link } = useSharedRoutine(code);
  if (link.loading || !shared) return <LinkTrouble link={link} signedIn={signedIn} thing="routine" />;

  const { routine, exerciseById } = routineFromShared(shared);
  const report = <ReportSharedLink thing="routine" name={shared.name} path={`/r/${code}`} signedIn={signedIn} />;
  return (
    <>
      <PageBody routine={routine} exerciseById={exerciseById} sharedBy={shared.sharedBy} cover coverLogo={signedIn ? null : <CoverLogo />} />
      {!signedIn && <WhatIsHuddle beside={isTimedRoutine(routine) ? 'timed routines like this one' : 'routines like this one'} />}
      {signedIn ? (
        <SignedInBar code={code} routine={routine} sharedBy={shared.sharedBy} report={report} />
      ) : (
        <>
          {report}
          {/* Adding it is what someone arriving here came to do, and it starts with signing up. */}
          <SignUpBar path={`/r/${code}`} label="Add this routine" state={{ sharedRoutineName: shared.name }} />
        </>
      )}
    </>
  );
}

// Nothing to add (round 1 and round 2), read from the lists this device holds:
//   your own link (on your own list with this code): "This is your routine." with Open
//   already added for the person on screen (a copy made from this link, whatever it's called now;
//   sharedRoutine.js#isCopyOf, the Explore card's match too): "In your routines." with Open
// With "See what changed" beside Open when the original has moved on since (RoutineUpdate.jsx).
// `report` stands over the bar, except on your own.
// While a list hasn't loaded, Start is offered, and on a routine you have it starts (or, for later, opens) that one.
function SignedInBar({ code, routine, sharedBy, report }) {
  const { name } = routine;
  const { selfPersonId } = useAccountAccess();
  const { activePersonId } = useAppState();
  const { routines: ownList } = useRoutines(selfPersonId);
  const { routines: activeList } = useRoutines(activePersonId);
  const navigate = useNavigate();
  const [seeingChanges, setSeeingChanges] = useState(false);
  // Start stays on screen until its copy opens: their list has the copy a second or two before that.
  const [adding, setAdding] = useState(false);
  // Who is on screen with this page, nobody once it is left: a save can take seconds. Kept here, not in the
  // Start bar, which goes the moment the copy is in the list.
  const hereFor = useRef(null);
  useEffect(() => {
    hereFor.current = activePersonId;
    return () => {
      hereFor.current = null;
    };
  }, [activePersonId]);
  const yours = ownList.find((r) => r.shareCode === code);
  const added = yours ? null : activeList.find((r) => isCopyOf(r, { code, sharedBy, name }));
  const have = yours ?? added;
  if (have && !adding) {
    return (
      <>
        {!yours && report}
        <div className="routine-page-bar shared-routine-bar">
          <p className="shared-routine-bar-hint">{yours ? 'This is your routine.' : 'In your routines.'}</p>
          <div className="shared-routine-bar-buttons">
            <Button variant="primary" onClick={() => navigate(routinePagePath(have.id))} style={{ flex: 1 }}>
              Open
            </Button>
            {added?.updateAvailable === true && (
              <Button onClick={() => setSeeingChanges(true)} style={{ flex: 1 }}>
                See what changed
              </Button>
            )}
          </div>
          {seeingChanges && added && (
            <RoutineUpdateSheet routine={added} personId={activePersonId} onClose={() => setSeeingChanges(false)} />
          )}
        </div>
      </>
    );
  }
  return (
    <>
      {report}
      <StartBar code={code} routine={routine} hereFor={hereFor} onSaving={setAdding} />
    </>
  );
}

// Signed in: Start, for the person on screen, which saves their own copy and begins it. "Who's doing this?" asks
// first where a routine can be on everyone's list, and ticking somebody else is what puts it there (Nate,
// 2026-12-30). Under it, adding it for later, which says whose routines it goes to, so nothing asks (Nate,
// 2026-12-29: "Wouldn't it automatically be associated to the person pill that is selected?"); picking somebody else
// at the top keeps this page (AppShell.jsx). Both are online-only (useGatedMutation).
function StartBar({ code, routine: shown, hereFor, onSaving }) {
  const { name } = shown;
  const fromLog = useLocation().state?.from === 'log';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { account, people } = useAuth();
  const { activePersonId } = useAppState();
  const { canWritePerson } = useAccountAccess();
  const { showToast } = useUI();
  const { startNew, whoSheet } = useRoutineStart();
  const { online, run } = useGatedMutation({ offlineMessage: NEEDS_CONNECTION, showServerMessage: true });
  const [saving, setSaving] = useState(null); // 'start' or 'later'

  const who = (people ?? []).find((p) => p.id === activePersonId)?.name;
  const whose = who ? `${who}’s routines` : 'your routines';
  const alone = (people ?? []).length < 2;

  // `personId`'s own copy, on everyone's list when it is `together`. Answers { routine, alreadyHad, shared }.
  async function bringOver(personId, together = false) {
    const { routine: copy, alreadyHad } = await addSharedRoutine(code, personId);
    await refreshExerciseLists(queryClient, personId);
    let routine = copy;
    let shared = copy.family === true;
    if (together && !shared) {
      const catalog = queryClient.getQueryData(queryKeys.exercises()) ?? [];
      try {
        routine = await shareWithEveryone(personId, copy, {
          defaultUnit: account?.defaultUnit,
          exerciseOf: (id) => catalog.find((e) => e.id === id),
        });
        shared = true;
      } catch (error) {
        console.error('Added, but not shared', error);
      }
    }
    await refreshRoutineLists(queryClient);
    // The copy's page and its workout read the lists this device holds. If that refresh could not land (a signal
    // that went after the save), the copy the server answered with goes on top, where it is on the server, rather
    // than open a page saying it isn't in the list.
    for (const id of shared ? people.map((p) => p.id) : [personId]) {
      queryClient.setQueryData(queryKeys.routines(id), (list) =>
        Array.isArray(list) && !list.some((r) => r.id === routine.id) ? [routine, ...list] : list,
      );
    }
    return { routine, alreadyHad, shared };
  }

  const openCopy = (routine, state) => navigate(routinePagePath(routine.id), { replace: true, state });

  // The page and its bar stay as they are until the copy opens: their list has it a second or two before that.
  function whileSaving(kind, action) {
    return async (...args) => {
      setSaving(kind);
      onSaving(true);
      const routine = await action(...args);
      if (routine) return routine;
      setSaving(null);
      onSaving(false);
      return null;
    };
  }

  const addForLater = whileSaving(
    'later',
    run(
      async () => {
        const personId = activePersonId;
        const { routine, alreadyHad } = await bringOver(personId);
        // They may have gone on to something else, or to someone else, while it was added: say so and leave them
        // there. Opening the copy showed the next person a routine that isn't in their list.
        const here = hereFor.current === personId;
        const list = here && alone ? 'your routines' : whose;
        showToast(alreadyHad ? `Already in ${list}` : `Added ${name} to ${list}`);
        // A new account that arrived through this link held its welcome until now (Duet, C): opening
        // the copy leaves this page, which is what lifts the hold (AppShell).
        if (!here) return null;
        if (!alreadyHad) leaveCover();
        openCopy(routine, alreadyHad ? null : { justAdded: true });
        return routine;
      },
      { errorMessage: "Couldn't add that routine. Try again." },
    ),
  );

  // Answers with the routine to begin, or nothing when it couldn't be saved or this page was left.
  const saveToStart = whileSaving(
    'start',
    run(
      async (personIds) => {
        const holding = personIds.includes(activePersonId);
        const together = personIds.length > 1;
        const personId = holding ? activePersonId : personIds[0];
        const { routine, alreadyHad, shared } = await bringOver(personId, together);
        const here = hereFor.current === activePersonId;
        const saved = shared ? 'everyone’s routines' : alone ? 'your routines' : `${people.find((p) => p.id === personId)?.name}’s routines`;
        if (together && !shared) {
          // Added, and nothing begun: their own page has Share with family and Start.
          showToast(`Added ${name}, but it isn't on everyone's list yet. Try again.`, { tone: 'error' });
          if (here) openCopy(routine, { justAdded: true });
          return null;
        }
        if (!alreadyHad || !here) showToast(`Saved ${name} to ${saved}`);
        if (!here) return null;
        // Starting is an answer to the welcome a new account from a link still has waiting (AppShell): Day 1 must
        // not open over the workout.
        clearOnboardingPending(account?.id);
        // Back from the workout is the copy's own page, never this one. For somebody else it is their Log page.
        if (holding) openCopy(routine, fromLog ? { from: 'log' } : null);
        else navigate(LOG_PATH, { replace: true });
        return routineAsDone(routine);
      },
      { errorMessage: "Couldn't start that routine. Try again." },
    ),
  );

  // Somebody this login can't add for: whose list it would be, with a lock, where Start would be, as on a routine's
  // own page (RoutinePage's PageBar).
  if (!canWritePerson(activePersonId)) {
    return who ? (
      <p className="routine-page-viewonly">
        <IconLock size={16} />
        You can only look at {whose}
      </p>
    ) : null;
  }
  return (
    <div className="routine-page-bar routine-page-bar--again">
      <OfflineDisabledWrap message={NEEDS_CONNECTION}>
        <Button
          variant="primary"
          onClick={() => startNew(shown, saveToStart)}
          disabled={saving != null}
          aria-label={saving === 'start' ? `Starting ${name}` : `Start ${name}`}
          style={{ width: '100%' }}
        >
          <IconPlay size={16} />
          {saving === 'start' ? 'Starting…' : 'Start'}
        </Button>
      </OfflineDisabledWrap>
      {/* The reason both are off, as words rather than OfflineDisabledWrap's hover tooltip, which a phone never
          shows (round 1). The same condition as the wrap's own (useOnlineStatus), not a second one: resilience.md's
          register row for shared links. */}
      <p className="shared-routine-bar-hint">
        {online ? (
          <>
            Not ready yet?{' '}
            <button type="button" className="shared-routine-signin pressable" onClick={addForLater} disabled={saving != null}>
              {saving === 'later' ? 'Adding…' : alone ? 'Add it for later' : `Add to ${whose}`}
            </button>
          </>
        ) : (
          NEEDS_CONNECTION
        )}
      </p>
      {whoSheet}
    </div>
  );
}
