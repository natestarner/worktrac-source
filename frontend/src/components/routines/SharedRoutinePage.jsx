import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { useSharedRoutine } from '../../hooks/useSharedRoutine';
import { refreshExerciseLists } from '../../hooks/useExercises';
import { refreshRoutineLists, useRoutines } from '../../hooks/useRoutines';
import { queryKeys } from '../../api/queryKeys';
import { addSharedRoutine } from '../../api/shared';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Modal from '../shared/Modal';
import PersonCircle from '../shared/PersonCircle';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconPlus } from '../shared/icons';
import { LOG_PATH } from '../log/searchRoute';
import { PageBody } from './RoutinePage';
import { CoverLogo, LinkTrouble, PublicPage, ReportSharedLink, SignUpBar, WhatIsHuddle } from './SharedLink';
import { RoutineUpdateSheet } from './RoutineUpdate';
import { routinePagePath, ROUTINES_PATH, sharedRoutinePath } from './routineRoutes';
import { isCopyOf, routineFromShared } from './sharedRoutine';
import { isTimedRoutine } from '../../utils/timedSteps';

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
  const fromLog = useLocation().state?.from === 'log';
  const goBack = useGoBack(fromLog ? LOG_PATH : ROUTINES_PATH);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [code]);
  return (
    <div className="routine-page">
      <BackLink onClick={goBack}>&larr; {fromLog ? 'Log' : 'Routines'}</BackLink>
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
        <SignedInBar code={code} name={shared.name} sharedBy={shared.sharedBy} report={report} />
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
// While a list hasn't loaded, Add is offered, and Add on a routine you have opens it anyway ("Already
// in your routines").
//
// Added for someone else, the app switches to them and opens their copy. Until it does, this bar says
// so (Duet loop 3, S2): the switch makes their list "the person on screen", and the bar read "In your
// routines." under the adder for a moment before the page changed.
function SignedInBar({ code, name, sharedBy, report }) {
  const { selfPersonId } = useAccountAccess();
  const { activePersonId } = useAppState();
  const { routines: ownList } = useRoutines(selfPersonId);
  const { routines: activeList } = useRoutines(activePersonId);
  const navigate = useNavigate();
  const [handingOffTo, setHandingOffTo] = useState(null);
  const [seeingChanges, setSeeingChanges] = useState(false);
  // Who is on screen with this page, nobody once it is left: an Add can take seconds. Kept here, not in the
  // Add bar, which goes the moment the copy is in the list.
  const hereFor = useRef(null);
  useEffect(() => {
    hereFor.current = activePersonId;
    return () => {
      hereFor.current = null;
    };
  }, [activePersonId]);
  if (handingOffTo) {
    return (
      <div className="routine-page-bar shared-routine-bar">
        <p className="shared-routine-bar-hint" role="status">
          {handingOffTo.who ? `Opening ${handingOffTo.who}'s copy…` : 'Opening their copy…'}
        </p>
      </div>
    );
  }
  const yours = ownList.find((r) => r.shareCode === code);
  const added = yours ? null : activeList.find((r) => isCopyOf(r, { code, sharedBy, name }));
  const have = yours ?? added;
  if (have) {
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
      <AddBar code={code} name={name} onHandOff={setHandingOffTo} hereFor={hereFor} />
    </>
  );
}

// Signed in: Add, for the person on screen when this login can log for only them, else a choice of
// everyone it can log for. Online-only (useGatedMutation); the copy opens when it's made.
function AddBar({ code, name, onHandOff, hereFor }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { people } = useAuth();
  const { activePersonId, selectPerson, setLastTab } = useAppState();
  const online = useOnlineStatus();
  const { canWritePerson } = useAccountAccess();
  const { showToast } = useUI();
  const { pending, run } = useGatedMutation();
  const [choosing, setChoosing] = useState(false);

  const writable = (people ?? []).filter((p) => canWritePerson(p.id));
  // The person on screen first, then everyone else in the household's order.
  const choices = [...writable].sort((a, b) => (b.id === activePersonId) - (a.id === activePersonId));

  const nameOf = (personId) => (people ?? []).find((p) => p.id === personId)?.name;
  const add = run(
    async (personId) => {
      const result = await addSharedRoutine(code, personId);
      await Promise.all([refreshRoutineLists(queryClient), refreshExerciseLists(queryClient, personId)]);
      // The copy's page reads the list this device holds. If that refresh could not land (a signal
      // that went after the Add), put the copy the server answered with on top, where it is on the
      // server, rather than open a page saying it isn't in the list.
      queryClient.setQueryData(queryKeys.routines(personId), (list) =>
        Array.isArray(list) && !list.some((r) => r.id === result.routine.id) ? [result.routine, ...list] : list,
      );
      const copyPath = routinePagePath(result.routine.id);
      if (hereFor.current !== activePersonId) {
        // They went on to something else, or to someone else, while it was added: say so and leave them there.
        // Opening the copy showed the next person a routine that isn't in their list.
        const whose = `${nameOf(personId)}'s routines`;
        showToast(result.alreadyHad ? `Already in ${whose}` : `Added ${name} to ${whose}`);
        return;
      }
      if (personId !== activePersonId) {
        // Added for someone else: switch to them and open THEIR copy, naming them (round 1). The
        // switch itself navigates (AppShell goes to the person's last tab), so the copy's page is
        // made that person's last tab, in the same batch as the switch, rather than navigated to
        // here and then overridden.
        const who = nameOf(personId);
        onHandOff?.({ who });
        selectPerson(personId);
        setLastTab(copyPath);
        showToast(result.alreadyHad ? `Already in ${who}'s routines` : `Added ${name} to ${who}'s routines`);
        return;
      }
      showToast(result.alreadyHad ? 'Already in your routines' : `Added ${name} to your routines`);
      // A new account that arrived through this link held its welcome until now (Duet, C): opening
      // the copy leaves this page, which is what lifts the hold (AppShell).
      navigate(copyPath, { replace: true });
    },
    {
      offlineMessage: 'Adding a routine needs a connection.',
      errorMessage: "Couldn't add that routine. Try again.",
      showServerMessage: true,
    },
  );

  // This login can add it for nobody: no bar (Duet loop 5, N23), as on a routine page it can't change.
  if (choices.length === 0) return null;
  const onAdd = () => (choices.length > 1 ? setChoosing(true) : add(choices[0].id));
  return (
    <div className="routine-page-bar">
      <div className="shared-routine-add">
        <OfflineDisabledWrap message="Adding a routine needs a connection.">
          {/* "Add to routines" in every household (Duet loop 5, N11): with several people it then asks
              who for. */}
          <Button variant="primary" onClick={onAdd} disabled={pending} aria-label={`Add ${name}`} style={{ width: '100%' }}>
            <IconPlus size={20} />
            Add to routines
          </Button>
        </OfflineDisabledWrap>
        {/* The reason the button is off, as words under it rather than OfflineDisabledWrap's hover
            tooltip, which a phone never shows (round 1). The same condition as the wrap's own
            (useOnlineStatus), not a second one: resilience.md's register row for shared links. */}
        {!online && <p className="shared-routine-offline">Adding a routine needs a connection.</p>}
      </div>
      {choosing && (
        <Modal title="Add it for" onClose={() => setChoosing(false)} align="bottom" width={480}>
          <div className="routine-menu" role="group" aria-label="Add it for">
            {choices.map((person) => (
              <button
                key={person.id}
                type="button"
                className="routine-menu-item pressable"
                disabled={pending}
                onClick={() => {
                  setChoosing(false);
                  add(person.id);
                }}
              >
                <span>
                  <PersonCircle personId={person.id} size={30} />
                  {person.name}
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
