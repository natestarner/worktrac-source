import { useState } from 'react';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import SearchInput from '../shared/SearchInput';
import SortSheet, { SortButton } from '../shared/SortControl';
import { IconClipboardList, IconPlay } from '../shared/icons';
import CardPictures from '../routines/CardPictures';
import JoinRow from '../routines/JoinRow';
import RoutineDrawings from '../routines/RoutineDrawings';
import TypeLine from '../routines/TypeLine';
import { useAppState } from '../../context/AppStateContext';
import { runSlot } from '../../lib/programEntries';
import { toLocalDateStr } from '../../utils/datetime';
import { PROGRAM_SORTS, filterPrograms, programSortLabel, sortPrograms } from '../../utils/programCard';
import { nextDay, planOf } from '../../utils/programPlan';
import { count, dayAhead, doneText, placeText, programWho } from '../../utils/programWords';
import ProgramBar from './ProgramBar';
import { useOpenProgram } from './programRoutes';
import { programPicture } from './sharedProgram';

// Programs, the Routines tab's second view: the same page as its routines (search, sort, + and cards), so what is
// learned on one works on the other (Nate, 2026-12-30). The one being done starts its next workout from here.
// `newButton` is the tab's own +; `onStart` is null for somebody who may only look.
export default function ProgramsList({ programs, active, everyRoutine, exerciseById, unavailable, narrow, newButton, playing, joinableGroups, personId, onStart, onOpenPlayer, isUnderWay, onResume }) {
  const { programSort, setProgramSort } = useAppState();
  const open = useOpenProgram('programs');
  const [query, setQuery] = useState('');
  const [sortOpen, setSortOpen] = useState(false);

  if (unavailable) {
    return (
      <EmptyState
        icon={IconClipboardList}
        title="Programs need a connection the first time."
        body="You can still log any exercise from the Log tab."
      />
    );
  }
  if (programs.length === 0) return null;

  const shown = filterPrograms(sortPrograms(programs, programSort, active), query);
  return (
    <section aria-label="Programs">
      <div className="routines-controls">
        <div className="routines-search-row tool-row">
          <SearchInput
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            placeholder={narrow ? 'Search' : `Search ${count(programs.length, 'program')}`}
            aria-label="Search programs"
            enterKeyHint="search"
          />
          <SortButton label={programSortLabel(programSort)} onClick={() => setSortOpen(true)} />
          {newButton}
        </div>
        <div className="routines-count" aria-live="polite">
          {query.trim() ? `${shown.length} of ${programs.length}` : ''}
        </div>
      </div>
      {shown.length === 0 && <p className="routines-no-match">No programs match.</p>}
      <div className="routines-list">
        {shown.map((program) => (
          <ProgramCard
            key={program.id}
            program={program}
            doing={program === active}
            everyRoutine={everyRoutine}
            exerciseById={exerciseById}
            onOpen={() => open(program.id)}
            playing={playing}
            joinableGroups={joinableGroups}
            personId={personId}
            onStart={onStart}
            onOpenPlayer={onOpenPlayer}
            isUnderWay={isUnderWay}
            onResume={onResume}
          />
        ))}
      </div>
      {sortOpen && (
        <SortSheet title="Sort programs" options={PROGRAM_SORTS} value={programSort} onChange={setProgramSort} onClose={() => setSortOpen(false)} />
      )}
    </section>
  );
}

function ProgramCard({ program, doing, everyRoutine, exerciseById, onOpen, playing, joinableGroups, personId, onStart, onOpenPlayer, isUnderWay, onResume }) {
  const plan = planOf(program);
  // Each of its routines once, in the program's order.
  const routines = [...new Set(program.workouts.map((w) => w.routineId))].map((id) => everyRoutine.find((r) => r.id === id)).filter(Boolean);
  // One row, whatever part of a routine an exercise is in.
  const pictures = programPicture(routines, Infinity).exercises.map(({ exerciseId, exerciseName }) => ({ exerciseId, exerciseName }));
  const place = plan.current && `Week ${plan.current.number} of ${plan.weeks.length}`;
  const next = doing ? plan.next : null;
  const routine = next && onStart && everyRoutine.find((r) => r.id === next.workout.routineId);
  const day = routine ? nextDay(program) : null;
  // Not one of their training days: Start still works, and doesn't ask to be tapped (as on Log, ProgramNext.jsx).
  const later = day != null && toLocalDateStr(day) !== toLocalDateStr(new Date()) ? dayAhead(day) : null;
  const from = routine && { slot: runSlot(program.id, next), people: program.people };
  const resumes = routine && !playing(routine) && isUnderWay?.(routine, from) === true;
  const group = routine ? joinableGroups.get(String(routine.id)) : null;
  // Named for where it goes, and quiet: the program's page (Nate, 2026-12-30).
  const see = (
    <button type="button" className="routine-card-start routine-card-start--quiet program-card-see pressable" onClick={onOpen} aria-label={`See program: ${program.name}`}>
      See program
    </button>
  );
  return (
    <Card className={`routine-card program-card${doing && !plan.finished ? ' program-card--doing' : ''}`}>
      <TypeLine tags={[doing && place ? place : count(plan.weeks.length, 'week')]} others={[programWho(program)]} />
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>{program.name}</button>
      </h3>
      <CardPictures cover={program.cover}>
        <RoutineDrawings routine={{ exercises: pictures }} exerciseById={exerciseById} onOpen={onOpen} />
      </CardPictures>
      {program.mine && <ProgramBar plan={plan} />}
      {group && (
        <div className="routine-card-above">
          <JoinRow group={group} personId={personId} routineName={routine.name} />
        </div>
      )}
      <div className="routine-card-foot">
        <div className="routine-card-foot-text">
          <div className="routine-card-facts">{program.mine ? doneText(plan) : count(plan.total, 'workout')}</div>
          <div className="routine-card-last">{[placeText(program, plan, doing), resumes ? 'You’re doing this now' : later].filter(Boolean).join(' · ')}</div>
        </div>
        {!routine && see}
      </div>
      {routine && (
        <div className="program-card-actions">
          {see}
          {playing(routine) ? (
            <button type="button" className="routine-card-start pressable" onClick={onOpenPlayer} aria-label={`Open ${routine.name} in the player`}>
              Open
            </button>
          ) : resumes ? (
            <button type="button" className="routine-card-start pressable" onClick={() => onResume(routine, from)} aria-label={`Open ${routine.name}`}>
              Open
            </button>
          ) : (
            <button
              type="button"
              className={`routine-card-start pressable${later || group ? ' routine-card-start--quiet' : ''}`}
              onClick={() => onStart(routine, from)}
              aria-label={`Start ${routine.name}`}
            >
              <IconPlay size={14} />
              Start
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
