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
import { rememberAfterSignIn } from '../../lib/afterSignIn';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import Skeleton from '../shared/Skeleton';
import { IconClipboardList, IconPlus } from '../shared/icons';
import { LOG_PATH } from '../log/searchRoute';
import { authPageStyle } from '../auth/authStyles';
import { isNativeApp } from '../../lib/native';
import appStoreBadge from '../../assets/app-store-badge.svg';
import logoLight from '../../assets/huddle-lockup-vertical-onlight.svg';
import logoDark from '../../assets/huddle-lockup-vertical-ondark.svg';
import { PageBody } from './RoutinePage';
import { RoutineUpdateSheet } from './RoutineUpdate';
import { routinePagePath, ROUTINES_PATH, sharedRoutinePath } from './routineRoutes';
import { isCopyOf, routineFromShared } from './sharedRoutine';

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
  if (!inApp) {
    return (
      <div style={{ ...authPageStyle, alignItems: 'flex-start' }}>
        <div className="shared-routine-public">
          <SharedRoutine code={code} signedIn={false} />
        </div>
      </div>
    );
  }
  return <InAppSharedRoutine code={code} />;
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
  const { routine: shared, loading, inactive, busy, unavailable, refetch } = useSharedRoutine(code);
  const navigate = useNavigate();

  // Signed out, the page stands on its own: Huddle's name sits at the top of the cover (Duet loop 4).
  // The cover is dark in both themes, so the lockup is the one drawn for a dark ground.
  const logo = signedIn ? null : <img src={logoDark} alt="Huddle" className="shared-cover-logo" />;
  if (loading) {
    return (
      <>
      {!signedIn && <PublicLogo />}
      <Card>
        <Skeleton width={200} height={22} style={{ marginBottom: 12 }} />
        <Skeleton width={160} height={14} style={{ marginBottom: 20 }} />
        <Skeleton width="100%" height={120} />
      </Card>
      </>
    );
  }
  if (inactive) {
    return (
      <>
      {!signedIn && <PublicLogo />}
      <EmptyState
        icon={IconClipboardList}
        title="This link isn't active"
        body="Whoever shared it may have stopped sharing it. Ask them for a new link."
        action={signedIn && <Button onClick={() => navigate(ROUTINES_PATH)}>Go to your routines</Button>}
      />
      {!signedIn && <WhatIsHuddle />}
      {!signedIn && <StartBar />}
      </>
    );
  }
  if (busy) {
    return (
      <>
      {!signedIn && <PublicLogo />}
      <EmptyState
        icon={IconClipboardList}
        title="Too many opens from this network"
        body="Try again in a minute."
        action={<Button onClick={() => refetch()}>Try again</Button>}
      />
      </>
    );
  }
  if (unavailable || !shared) {
    return (
      <>
      {!signedIn && <PublicLogo />}
      <EmptyState
        icon={IconClipboardList}
        title="Opening a shared routine needs a connection"
        body="Once it has opened here, it opens without one too."
        action={<Button onClick={() => refetch()}>Try again</Button>}
      />
      </>
    );
  }

  const { routine, exerciseById } = routineFromShared(shared);
  return (
    <>
      <PageBody routine={routine} exerciseById={exerciseById} sharedBy={shared.sharedBy} cover coverLogo={logo} />
      {!signedIn && <WhatIsHuddle besideRoutine />}
      {signedIn ? <SignedInBar code={code} name={shared.name} sharedBy={shared.sharedBy} /> : <SignUpBar code={code} name={shared.name} />}
    </>
  );
}

// The lockup over a page with no cover (a link that isn't active), on the page's own ground.
function PublicLogo() {
  return (
    <picture>
      <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
      <img src={logoLight} alt="Huddle" className="shared-routine-logo" />
    </picture>
  );
}

// For someone who has never heard of Huddle (Duet loop 4). The App Store badge is Apple's own, at its
// 40px minimum with its clear space (Apple's App Store marketing guidelines). Not in the App Store app,
// which is already Huddle: there it would link to itself. Decided by platform, through lib/native.
const APP_STORE_URL = 'https://apps.apple.com/us/app/huddle-workout-tracker/id6826555272';

function WhatIsHuddle({ besideRoutine = false }) {
  return (
    <section className="shared-what" aria-labelledby="shared-what-title">
      <h2 id="shared-what-title" className="shared-what-title">What is Huddle?</h2>
      <p className="shared-what-body">
        A workout tracker for the whole family: log sets, run timed routines{besideRoutine && ' like this one'}, and keep
        everyone&rsquo;s training in one place.
      </p>
      {!isNativeApp() && (
        <a className="shared-what-badge" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
          <img src={appStoreBadge} alt="Download on the App Store" height="40" />
        </a>
      )}
    </section>
  );
}

// Nothing to add (round 1 and round 2), read from the lists this device holds:
//   your own link (on your own list with this code): "This is your routine." with Open
//   already added for the person on screen (a copy made from this link, whatever it's called now;
//   sharedRoutine.js#isCopyOf, the Explore card's match too): "In your routines." with Open
// With "See what changed" beside Open when the original has moved on since (RoutineUpdate.jsx).
// While a list hasn't loaded, Add is offered, and Add on a routine you have opens it anyway ("Already
// in your routines").
//
// Added for someone else, the app switches to them and opens their copy. Until it does, this bar says
// so (Duet loop 3, S2): the switch makes their list "the person on screen", and the bar read "In your
// routines." under the adder for a moment before the page changed.
function SignedInBar({ code, name, sharedBy }) {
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
    );
  }
  return <AddBar code={code} name={name} onHandOff={setHandingOffTo} hereFor={hereFor} />;
}

// Signed out: both buttons bring the person back to this link once they're in (afterSignIn.js). A new
// account lands here before the welcome and tour (Duet, C: they wait until after Add).
function SignUpBar({ code, name }) {
  const navigate = useNavigate();
  const go = (path) => () => {
    rememberAfterSignIn(`/r/${code}`);
    // The sign-up page names the routine they're about to add (round 1). Only the name, and only in
    // this tab's history state: nothing about the link is stored.
    navigate(path, { state: { sharedRoutineName: name } });
  };
  // Adding it is what someone arriving here came to do, and it starts with signing up.
  return <SignedOutBar label="Add this routine" onStart={go('/register')} onSignIn={go('/login')} />;
}

// Signed out on a link that isn't active: a way into Huddle all the same (Nate, 2026-12-26). Nothing to come
// back to, so unlike SignUpBar it doesn't remember this link.
function StartBar() {
  const navigate = useNavigate();
  return (
    <SignedOutBar label="Start free" onStart={() => navigate('/register')} onSignIn={() => navigate('/login')} />
  );
}

// One main button (Duet loop 4), and for someone who already has Huddle, signing in instead.
function SignedOutBar({ label, onStart, onSignIn }) {
  return (
    <div className="routine-page-bar shared-routine-bar">
      <div className="shared-routine-bar-buttons">
        <Button variant="primary" onClick={onStart} style={{ flex: 1 }}>
          {label}
        </Button>
      </div>
      <p className="shared-routine-bar-hint">
        Already have Huddle?{' '}
        <button type="button" className="shared-routine-signin pressable" onClick={onSignIn}>
          Sign in
        </button>
      </p>
    </div>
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
                <span>{person.name}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
