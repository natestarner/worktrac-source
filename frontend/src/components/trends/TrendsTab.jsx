import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useCatalogById } from '../../hooks/useCatalogById';
import { useDistanceStyles } from '../../hooks/useDistanceStyles';
import { useTrendsRange } from '../../hooks/useTrendsRange';
import { useKeepPlace, useRestoreListScroll } from '../../hooks/useListScroll';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useMuscleMap } from '../../hooks/useMuscleMap';
import { useViewerZone } from '../../hooks/useViewerZone';
import { useWaitingWorkouts } from '../../hooks/useWaitingWorkouts';
import { useTrendsOverview } from '../../hooks/useTrendsOverview';
import { formatDay } from '../../utils/dateRange';
import { exercisesForMuscle } from '../../utils/muscleSets';
import { ALL_WEEKS } from '../../utils/trendsPeriod';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import HistoryWindowNotice, { HistoryWindowHeading } from '../shared/HistoryWindowNotice';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import RefreshIndicator from '../shared/RefreshIndicator';
import Skeleton from '../shared/Skeleton';
import { rangeReachesPastWindow, windowLabel } from '../shared/historyWindowCopy';
import { IconTrendingUp } from '../shared/icons';
import { programPath } from '../programs/programRoutes';
import ActivityCard from './ActivityCard';
import ConsistencyHeatmap from './ConsistencyHeatmap';
import ExerciseList from './ExerciseList';
import FirstWeek from './FirstWeek';
import MuscleMapCard from './MuscleMapCard';
import MuscleSheet from './MuscleSheet';
import ProgramCard from './ProgramCard';
import PeriodToggle from './PeriodToggle';
import RoutinesCard from './RoutinesCard';
import StreakSheet from './StreakSheet';
import AskYourAi from './AskYourAi';
import WorthALook from './WorthALook';
import { periodWords } from './periodWords';
import { trendsExercisePath, trendsRoutinePath } from './trendsRoutes';

// Trends: one big chart leads (Nate, 2026-12-26), then the exercises and the routines behind it, anything worth a look, the
// muscles and the calendar. Everything on it opens something: a bar, a day or a record its workouts in History, an exercise or a
// routine its own page (TrendsExercisePage, TrendsRoutinePage), a muscle the exercises that worked it.

// How many exercises the list shows before "All N exercises": enough to fill the column beside the muscles.
const ROWS = 4;
const ROWS_WIDE = 8;
// Routines have fewer, since most people do three or four in turn, and take some of the exercises' room there.
const ROWS_BESIDE_ROUTINES = 5;
const ROUTINE_ROWS = 3;
const ROUTINE_ROWS_WIDE = 4;

// Each placeholder is about the size of the card it stands for, so little moves when the numbers arrive.
function TrendsSkeleton({ muscleMapOn }) {
  return (
    <div data-testid="trends-skeleton" className="trends-page">
      <Skeleton width="100%" height={48} radius={12} />
      <Card size="dense">
        <Skeleton width={110} height={13} style={{ marginBottom: 12 }} />
        <Skeleton width={170} height={38} style={{ marginBottom: 12 }} />
        <Skeleton width="100%" height={172} radius={8} style={{ marginBottom: 16 }} />
        <Skeleton width="100%" height={56} radius={12} />
      </Card>
      <Card size="dense">
        <Skeleton width={190} height={13} style={{ marginBottom: 12 }} />
        <Skeleton width="100%" height={280} radius={8} />
      </Card>
      {/* The two bodies, or, with the muscle highlighter off, the two-line note that stands in for them. */}
      <Card size="dense">
        <Skeleton width={190} height={13} style={{ marginBottom: 12 }} />
        <Skeleton width="100%" height={muscleMapOn ? 300 : 64} radius={8} />
      </Card>
      <Card size="dense">
        <Skeleton width={170} height={13} style={{ marginBottom: 12 }} />
        <Skeleton width="100%" height={107} radius={8} />
      </Card>
    </div>
  );
}

// Keyed by person: a bar, a muscle or the streak left open is never carried to somebody else's numbers.
export default function TrendsTab() {
  const { activePersonId } = useAppState();
  return <TrendsContent key={activePersonId} />;
}

function TrendsContent() {
  const { activePersonId, trendsWeeklyMetric, setTrendsWeeklyMetric, bodyFigure } = useAppState();
  const { weeks, setTrendsRange, historyWindow, windowStart } = useTrendsRange(activePersonId);
  const { account, people } = useAuth();
  const unit = account?.defaultUnit || 'lb';
  const personName = people?.find((p) => String(p.id) === String(activePersonId))?.name;
  const muscleMap = useMuscleMap();
  const catalogById = useCatalogById();
  const styles = useDistanceStyles();
  const wide = useMediaQuery('(min-width: 700px)');
  const zone = useViewerZone();
  const location = useLocation();
  const navigate = useNavigate();
  const keepPlace = useKeepPlace();

  const { overview, period, exercises, routines, muscleSets, notices, digests, loading, isFetching, isPaused, isError, updatedAt } =
    useTrendsOverview(activePersonId, weeks);
  const waiting = useWaitingWorkouts(activePersonId);
  const hiddenFromView = historyWindow?.hiddenSessions ?? 0;

  // The bar read under the chart, by its first day; the latest until one is picked.
  const [pickedBar, setPickedBar] = useState(() => location.state?.pickedBar ?? null);
  // The sheet a page was opened from, as it was left, unless the person was changed there. Taken once, so a reload
  // doesn't open it again.
  const [left] = useState(() => {
    const sheet = location.state?.trendsSheet;
    return sheet?.personId === activePersonId ? sheet : null;
  });
  useEffect(() => {
    if (!location.state?.trendsSheet) return;
    const { trendsSheet: _taken, ...rest } = location.state;
    navigate(location.pathname, { replace: true, state: rest });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const placeIn = (list) => (left?.list === list ? left : null);
  const [muscleSheet, setMuscleSheet] = useState(() => placeIn('muscle')); // { muscle, scroll }
  const muscle = muscleSheet?.muscle ?? null;
  const openMuscle = ({ code, name }) => setMuscleSheet({ muscle: { code, name } });
  const [showingStreak, setShowingStreak] = useState(false);
  const muscleExercises = useMemo(
    () =>
      muscle && exercisesForMuscle(digests, [...catalogById.values()], muscle.code, { weeks, zone, now: Date.now() }),
    [muscle, digests, catalogById, weeks, zone],
  );

  useRestoreListScroll(overview != null);

  // `sheet` says which list it was opened from and how that stood; undefined clears one kept before.
  function open(path, state, sheet) {
    keepPlace({ pickedBar, trendsSheet: sheet && { ...sheet, personId: activePersonId } });
    navigate(path, { state });
  }
  const openExercise = (exerciseId, sheet) => open(trendsExercisePath(exerciseId), { from: 'trends' }, sheet);
  const openRoutine = (routineId, sheet) => open(trendsRoutinePath(routineId), { from: 'trends' }, sheet);
  const openProgram = (programId) => open(programPath(programId), { from: 'trends' });
  const openDates = (range) => open('/app/history', { historyDates: { ...range, backTo: 'Trends', backPath: location.pathname } });

  // Nothing held AND nothing coming. Trends is built on this device from the person's History
  // (useStatsFromHistory), so it works offline whenever History is here -- which it is for anyone
  // this device has shown before (offlineCacheWarm). What is left is a device that has NEVER held
  // this person's History: a new device, or a trainer opening a client for the first time, with no
  // connection. While PAUSED, isLoading is false and there is no data; on a hard ERROR, likewise --
  // so a skeleton here would be a spinner over a request that will never succeed. Saying so is the
  // honest option; there is nothing to show and nothing to queue. Registered in
  // .claude/rules/resilience.md.
  if (!overview && (isPaused || isError)) {
    return (
      <EmptyState
        icon={IconTrendingUp}
        title="Trends need a connection"
        body="This person’s workouts haven’t downloaded to this device yet. You can still log sets; once they download, Trends works offline too."
      />
    );
  }

  if (loading || !overview) {
    return <TrendsSkeleton muscleMapOn={muscleMap.on} />;
  }

  const toggle = <PeriodToggle weeks={weeks} onChange={setTrendsRange} windowStart={windowStart} />;

  // Nothing here at all. hasAnyHistory is read before the Free window and separates two cases:
  // someone who has never trained, who has no range to choose (Duet loop 5, N21), and someone on Free
  // whose workouts are all behind the window -- where "try a wider range" would send them in a circle.
  if (!period.lastWorkout) {
    if (overview.hasAnyHistory || hiddenFromView > 0) {
      return (
        <div className="trends-page">
          {toggle}
          <EmptyState
            icon={IconTrendingUp}
            title={`No workouts in ${windowStart ? windowLabel(windowStart) : `the last ${weeks} weeks`}`}
            body="Earlier training is part of your full history."
            action={
              <HistoryWindowNotice
                plan={account?.plan}
                historyWindow={historyWindow}
                lead={rangeReachesPastWindow(weeks, windowStart) ? `This range shows ${windowLabel(windowStart)} on Free.` : undefined}
              />
            }
          />
        </div>
      );
    }
    return <FirstWeek name={people?.length > 1 ? personName : null} zone={zone} waiting={waiting} />;
  }

  const words = periodWords(period, windowStart);
  return (
    <div>
      <RefreshIndicator show={isFetching && !loading} />
      <div className="trends-page">
        <OfflineDataNotice updatedAt={updatedAt} />
        {/* The control stays in view over what it changes, and lets go at the calendar, which it doesn't. */}
        <div className="trends-page">
          {toggle}
          {/* 4 weeks is whole inside the Free window, so the heading names it; All is the window. */}
          <HistoryWindowHeading
            plan={account?.plan}
            historyWindow={historyWindow}
            period={period.all ? undefined : `Last ${weeks} weeks`}
          />
          {period.totals.workoutCount === 0 ? (
            <Card as="section" size="dense" className="trends-none">
              <h2>No workouts in the last {period.all ? '5 years' : `${weeks} weeks`}</h2>
              <p>The last one was {formatDay(period.lastWorkout)}.</p>
              {!period.all && (
                <Button variant="secondary" onClick={() => setTrendsRange(ALL_WEEKS)}>
                  {windowStart ? `See ${windowLabel(windowStart)}` : 'See everything'}
                </Button>
              )}
            </Card>
          ) : (
            <>
              <ActivityCard
                period={period}
                overview={overview}
                metric={trendsWeeklyMetric}
                onMetric={setTrendsWeeklyMetric}
                unit={unit}
                windowStart={windowStart}
                named={!(windowStart && hiddenFromView > 0)}
                picked={pickedBar}
                onPick={setPickedBar}
                onOpenDates={openDates}
                onStreak={() => setShowingStreak(true)}
              />
              <ProgramCard personId={activePersonId} catalogById={catalogById} onOpen={openProgram} />
              <div className="trends-columns">
                <div className="trends-column">
                  <ExerciseList
                    exercises={exercises}
                    period={words}
                    count={!wide ? ROWS : routines.length ? ROWS_BESIDE_ROUTINES : ROWS_WIDE}
                    catalogById={catalogById}
                    styles={styles}
                    unit={unit}
                    place={placeIn('exercises')}
                    onOpen={(id, sheet) => openExercise(id, sheet && { ...sheet, list: 'exercises' })}
                  />
                  <RoutinesCard
                    routines={routines}
                    period={words}
                    count={wide ? ROUTINE_ROWS_WIDE : ROUTINE_ROWS}
                    weeks={weeks}
                    windowStart={windowStart}
                    catalogById={catalogById}
                    styles={styles}
                    unit={unit}
                    place={placeIn('routines')}
                    onOpen={(id, sheet) => openRoutine(id, sheet && { ...sheet, list: 'routines' })}
                  />
                  <WorthALook
                    notices={notices}
                    unit={unit}
                    windowStart={windowStart}
                    onOpenExercise={openExercise}
                    onOpenMuscle={openMuscle}
                  />
                </div>
                {/* The body the person chose in an exercise's About sheet; male until they choose. */}
                <MuscleMapCard
                  muscleSets={muscleSets}
                  period={words}
                  onOpenMuscle={openMuscle}
                  gender={bodyFigure ?? 'male'}
                  muscleMap={muscleMap}
                />
              </div>
            </>
          )}
        </div>
        <ConsistencyHeatmap workoutDays={overview.workoutDays} onOpenDay={(date) => openDates({ from: date, to: date })} />
        <AskYourAi
          personId={activePersonId}
          exercise={catalogById.get(exercises[0]?.exerciseId)?.name}
          onLeave={() => keepPlace({ pickedBar })}
        />
      </div>
      {showingStreak && (
        <StreakSheet overview={overview} period={period} windowStart={windowStart} onClose={() => setShowingStreak(false)} />
      )}
      {muscle && (
        <MuscleSheet
          muscle={muscle}
          exercises={muscleExercises}
          period={words}
          catalogById={catalogById}
          place={muscleSheet}
          onOpen={(id, sheet) => openExercise(id, { ...sheet, list: 'muscle', muscle })}
          onClose={() => setMuscleSheet(null)}
        />
      )}
    </div>
  );
}
