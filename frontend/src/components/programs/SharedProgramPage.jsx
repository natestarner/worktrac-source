import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { startProgram } from '../../api/programs';
import { addSharedProgram } from '../../api/shared';
import { leaveCover } from '../routines/addedMotion';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { refreshExerciseLists } from '../../hooks/useExercises';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { useKeepPlace } from '../../hooks/useListScroll';
import { holdProgram, usePrograms } from '../../hooks/usePrograms';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { useSharedProgram } from '../../hooks/useSharedProgram';
import { planOf } from '../../utils/programPlan';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import RoutineDrawings from '../routines/RoutineDrawings';
import { PageBody } from '../routines/RoutinePage';
import SharedCover from '../routines/SharedCover';
import { CoverLogo, LinkTrouble, PublicPage, ReportSharedLink, SignUpBar, WhatIsHuddle } from '../routines/SharedLink';
import { LOG_PATH } from '../log/searchRoute';
import { ROUTINES_PATH } from '../routines/routineRoutes';
import ProgramNote from './ProgramNote';
import ProgramWeeks, { SlotRow } from './ProgramWeeks';
import { ProgramUpdateSheet } from './ProgramUpdate';
import StartFor from './StartFor';
import { programPath, sharedProgramPath } from './programRoutes';
import { useOpenWeek } from './useOpenWeek';
import { withWeekTargets } from '../../utils/programNumbers';
import { programFacts, programFromShared, programPicture } from './sharedProgram';

const START_OFFLINE = 'Starting a program needs a connection.';

// A shared program, by the two doors a shared routine has (SharedRoutinePage):
//   /p/:code                   the link people are sent, standing on its own for somebody signed out
//   /app/shared/program/:code  the same page inside the app; Explore's cards open it
//
// Every workout opens to look at before starting, on this same page (?workout=, so Back returns to the weeks).
export default function SharedProgramPage({ inApp = false }) {
  const { code } = useParams();
  const { status } = useAuth();
  if (!inApp && status === 'authenticated') return <Navigate to={sharedProgramPath(code)} replace />;
  return inApp ? (
    <div className="routine-page">
      <SharedProgram code={code} signedIn />
    </div>
  ) : (
    <PublicPage>
      <SharedProgram code={code} signedIn={false} />
    </PublicPage>
  );
}

function SharedProgram({ code, signedIn }) {
  const { program: shared, ...link } = useSharedProgram(code);
  const [search] = useSearchParams();
  // Opened from the Log page's shelf (log/ReadyMadeShelf.jsx), or from Explore or a link.
  const location = useLocation();
  const fromLog = location.state?.from === 'log';
  const goBack = useGoBack(fromLog ? LOG_PATH : ROUTINES_PATH);
  const opened = shared && programFromShared(shared);
  const report = shared && <ReportSharedLink thing="program" name={shared.name} path={`/p/${code}`} signedIn={signedIn} />;
  // As it is that week, by the workout's place in the program.
  const slot = opened?.program.workouts[Number(search.get('workout') ?? NaN)];
  const workout = slot ? withWeekTargets(opened.routines[slot.routineId], slot) : null;

  // The week stays open under a workout, and Back comes to the same place in it, after a reload too.
  const openWeek = useOpenWeek(code, 1);
  const keepPlace = useKeepPlace();
  useEffect(() => {
    window.scrollTo(0, workout ? 0 : (location.state?.listScrollY ?? 0));
  }, [code, slot?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <title>{`${workout?.name ?? shared?.name ?? 'Shared program'} · Huddle`}</title>
      {workout ? (
        <SharedWorkout program={opened.program} routine={workout} exerciseById={opened.exerciseById} code={code} signedIn={signedIn} />
      ) : (
        <>
          {signedIn && <BackLink onClick={goBack}>&larr; {openWeek.opened != null ? 'Week 1' : { log: 'Log', explore: 'Explore' }[location.state?.from] ?? 'Routines'}</BackLink>}
          {link.loading || !shared ? (
            <LinkTrouble link={link} signedIn={signedIn} thing="program" />
          ) : (
            <>
              <Overview shared={shared} opened={opened} signedIn={signedIn} openWeek={openWeek} onLeave={keepPlace} />
              {!signedIn && <WhatIsHuddle beside="programs like this one" />}
              {signedIn ? (
                <SignedInBar code={code} program={opened.program} report={report} leaveFor={openWeek.leaveFor} />
              ) : (
                <>
                  {report}
                  <SignUpBar path={`/p/${code}`} label="Start this program" state={{ sharedProgramName: shared.name }} />
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

function Overview({ shared, opened, signedIn, openWeek, onLeave }) {
  const [, setSearch] = useSearchParams();
  const { program, routines, exerciseById } = opened;
  const plan = planOf(program);
  const week = plan.weeks.find((w) => w.number === openWeek.opened) ?? plan.weeks[0];
  const facts = programFacts(opened);
  return (
    <>
      <SharedCover
        logo={signedIn ? null : <CoverLogo />}
        cover={program.cover}
        drawings={<RoutineDrawings routine={programPicture(routines, 4)} exerciseById={exerciseById} limit={4} />}
        tags={['Program']}
        sharedBy={shared.sharedBy}
        name={shared.name}
        facts={{ lead: facts.lead, rest: [...facts.rest, facts.equipment].filter(Boolean) }}
      />
      {shared.note && <ProgramNote note={shared.note} />}
      <div ref={openWeek.weeks} className="program-weeks">
        <ProgramWeeks plan={plan} week={week} onWeek={openWeek.open}>
          {week.slots.map((slot) => (
            <SlotRow
              key={slot.workout.id}
              slot={slot}
              routine={routines[slot.workout.routineId]}
              exerciseById={exerciseById}
              onOpen={() => {
                onLeave();
                setSearch({ workout: slot.workout.id });
              }}
            />
          ))}
        </ProgramWeeks>
      </div>
    </>
  );
}

// One workout to look at, as its own page would show it. There is nothing to do with it here but go back.
function SharedWorkout({ program, routine, exerciseById, code, signedIn }) {
  const goBack = useGoBack(signedIn ? sharedProgramPath(code) : `/p/${code}`);
  return (
    <>
      <BackLink onClick={goBack}>&larr; {program.name}</BackLink>
      <PageBody routine={routine} exerciseById={exerciseById} shared="program" />
    </>
  );
}

// Theirs already (their own, or a copy made from this link, whatever it is called now): Open, and what changed
// since. Otherwise Start, or add it for later, which stays on screen until it is done: their list has the copy
// before anything has opened. `report` stands over it, except on their own.
function SignedInBar({ code, program, report, leaveFor }) {
  const { activePersonId } = useAppState();
  const { canWritePerson } = useAccountAccess();
  const { allowed, programs } = usePrograms(activePersonId);
  const navigate = useNavigate();
  const [seeingChanges, setSeeingChanges] = useState(false);
  const { add, adding, handingOffTo } = useAddProgram(code, leaveFor);
  if (handingOffTo) {
    return (
      <div className="routine-page-bar shared-routine-bar">
        <p className="shared-routine-bar-hint" role="status">{`Opening ${handingOffTo}'s program…`}</p>
      </div>
    );
  }
  const yours = programs.find((p) => p.shareCode === code);
  const have = yours ?? programs.find((p) => p.sourceShareCode === code);
  if (have && !adding) {
    return (
      <>
        {!yours && report}
        <div className="routine-page-bar shared-routine-bar">
          <p className="shared-routine-bar-hint">{yours ? 'This is your program.' : 'In your programs.'}</p>
          <div className="shared-routine-bar-buttons">
            <Button variant="primary" onClick={() => navigate(programPath(have.id), { state: { from: 'shared' } })} style={{ flex: 1 }}>
              Open
            </Button>
            {have.updateAvailable === true && (
              <Button onClick={() => setSeeingChanges(true)} style={{ flex: 1 }}>
                See what changed
              </Button>
            )}
          </div>
          {seeingChanges && <ProgramUpdateSheet program={have} personId={activePersonId} onClose={() => setSeeingChanges(false)} />}
        </div>
      </>
    );
  }
  if (!canWritePerson(activePersonId)) return report;
  if (!allowed) {
    // Behind its switch (earlyAccess.js): a link can reach somebody before programs do.
    return (
      <>
        {report}
        <div className="routine-page-bar shared-routine-bar">
          <p className="shared-routine-bar-hint">Programs aren&rsquo;t ready for your account yet.</p>
        </div>
      </>
    );
  }
  return (
    <>
      {report}
      <StartBar program={program} add={add} adding={adding} />
    </>
  );
}

// Makes their own copy and starts it. `adding` is 'start' or 'later' while it is on its way, else null;
// `handingOffTo` names somebody else it was started for, while the app goes over to them.
// `leaveFor` puts its page in this one's place (useOpenWeek.js).
function useAddProgram(code, leaveFor) {
  const queryClient = useQueryClient();
  const { people, account } = useAuth();
  const apart = account?.membersSeeEveryone === false;
  const { activePersonId, selectPerson, setLastTab } = useAppState();
  // The copy's page takes this one's place, so its Back goes where this one's would.
  const from = useLocation().state?.from === 'log' ? 'log' : 'routines';
  const { showToast } = useUI();
  const { pending, run } = useGatedMutation({ showServerMessage: true });
  const [kind, setKind] = useState(null);
  const [handingOffTo, setHandingOffTo] = useState(null);
  // Whose page this is while it is on screen. Somebody who has gone elsewhere since isn't pulled back.
  const showing = useRef(null);
  useEffect(() => {
    showing.current = activePersonId;
    return () => {
      showing.current = null;
    };
  }, [activePersonId]);

  // Two steps, so a start that fails leaves the copy added, on its page with Start program still there.
  // `request` null: for later.
  const add = run(
    async (request) => {
      setKind(request ? 'start' : 'later');
      const personId = !request || request.personIds.includes(activePersonId) ? activePersonId : request.personIds[0];
      const { program: copy } = await addSharedProgram(code, personId);
      const start = async () => {
        if (!request) return copy;
        try {
          const started = await startProgram(personId, copy.id, apart ? { ...request, personIds: [personId] } : request);
          // Where people can't see each other, everyone adds it for themselves, so each hears of its changes.
          for (const id of apart ? request.personIds.filter((other) => other !== personId) : []) {
            const { program: theirs } = await addSharedProgram(code, id);
            await startProgram(id, theirs.id, { ...request, personIds: [id] });
          }
          return started;
        } catch (error) {
          showToast(error?.message || `Added ${copy.name}, but it hasn't started. Try again.`);
          return null;
        }
      };
      // The copy's page draws its routines and their exercises, so they come before it opens.
      const [started] = await Promise.all([
        start(),
        refreshRoutineLists(queryClient),
        refreshExerciseLists(queryClient, personId),
      ]);
      await holdProgram(queryClient, personId, started ?? copy);
      const stayed = showing.current === activePersonId;
      if (!request) showToast(`Added ${copy.name} to your programs`);
      else if (started && !stayed) showToast(`Started ${copy.name}`);
      if (!stayed) return;
      const path = programPath(copy.id);
      leaveCover();
      if (personId !== activePersonId) {
        // Started for somebody else: over to them, as adding a routine does (SharedRoutinePage's AddBar).
        setHandingOffTo(people.find((p) => p.id === personId)?.name);
        selectPerson(personId);
        setLastTab(path);
        // The switch alone keeps this page (AppShell.jsx).
        leaveFor(path);
        return;
      }
      leaveFor(path, { from });
    },
    { offlineMessage: START_OFFLINE, errorMessage: "Couldn't add that program. Try again." },
  );
  return { add, adding: pending ? kind : null, handingOffTo };
}

function StartBar({ program, add, adding }) {
  const [starting, setStarting] = useState(false);
  return (
    <div className="routine-page-bar routine-page-bar--again">
      <OfflineDisabledWrap explain message={START_OFFLINE}>
        <Button variant="primary" onClick={() => setStarting(true)} disabled={!!adding} style={{ flex: 1 }}>
          {adding === 'start' ? 'Starting…' : 'Start this program'}
        </Button>
      </OfflineDisabledWrap>
      <p className="shared-routine-bar-hint">
        Not ready yet?{' '}
        <button type="button" className="shared-routine-signin pressable" onClick={() => add(null)} disabled={!!adding}>
          {adding === 'later' ? 'Adding…' : 'Add it for later'}
        </button>
      </p>
      {starting && (
        <StartFor
          program={program}
          onClose={() => setStarting(false)}
          onStart={(request) => {
            setStarting(false);
            add(request);
          }}
        />
      )}
    </div>
  );
}
