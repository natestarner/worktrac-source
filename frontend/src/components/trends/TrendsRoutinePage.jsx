import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useArrival } from '../../hooks/useArrival';
import { useCatalogById } from '../../hooks/useCatalogById';
import { useGoBack } from '../../hooks/useGoBack';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useKeepPlace, useOpensAtTop } from '../../hooks/useListScroll';
import { useRoutineTrends } from '../../hooks/useRoutineTrends';
import { useWhoHasIt } from '../../hooks/useWhoHasIt';
import { formatDay } from '../../utils/dateRange';
import { toLocalDateStr } from '../../utils/datetime';
import { exerciseCount } from '../../utils/routineCard';
import { formatRunLength } from '../../utils/routineRuns';
import { averageSeconds, setCount } from '../../utils/routineTrends';
import { isTimedRoutine } from '../../utils/timedSteps';
import { ALL_WEEKS } from '../../utils/trendsPeriod';
import { routinePagePath, routineReportPath, ROUTINES_PATH } from '../routines/routineRoutes';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import ChartHelp from '../shared/ChartHelp';
import EmptyState from '../shared/EmptyState';
import HistoryWindowNotice, { HistoryWindowHeading } from '../shared/HistoryWindowNotice';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import RefreshIndicator from '../shared/RefreshIndicator';
import Skeleton from '../shared/Skeleton';
import { windowLabel } from '../shared/historyWindowCopy';
import { IconChevronDown, IconChevronRight, IconClipboardList, IconTrendingUp } from '../shared/icons';
import ActivityBars, { barName } from './ActivityBars';
import { Comparison } from './ActivityCard';
import { Change, ExerciseRow } from './ExerciseList';
import Dotted from './Dotted';
import PeriodToggle from './PeriodToggle';
import RoutineTile from './RoutineTile';
import { RoutinesSheet } from './RoutinesCard';
import Sparkline from './Sparkline';
import WhoHasIt from './WhoHasIt';
import { ROUTINE_EXERCISES_HELP, ROUTINE_TIMES_HELP } from './chartHelp';
import { capitalized, periodWords } from './periodWords';
import { TIMES, plural, routineComparison, timesText, upCount, withWords } from './routineWords';
import { TRENDS_PATH, trendsExercisePath, trendsRoutinePath } from './trendsRoutes';
import { CHART_PACE, growBars } from './chartMotion';

// One routine over time: how often, how each exercise is going in it, each time, and who else has it. Opened from
// Trends' "Your routines", and from a routine's ⋯ on the Routines tab, where it took the report's place (Nate,
// 2026-12-26). Everything but "Who has it" is read off the History this device holds (useRoutineTrends), so it works
// with no signal once History is here.
//
// It says how often and how each exercise goes, and leaves out what would mislead: no total weight (heavier for fewer
// reps would read as worse), no "finished 5 of 6", and nothing about being faster.
export default function TrendsRoutinePage() {
  const { activePersonId } = useAppState();
  const { routineId } = useParams();
  // Another person's, or another routine's, page starts fresh: nothing picked, no list open.
  return <RoutineOverTime key={`${activePersonId} ${routineId}`} personId={activePersonId} routineId={Number(routineId)} />;
}

const SHOWN_TIMES = 3;
const dayOf = (time) => toLocalDateStr(time.startedAt);
const weekdayOf = (time) => formatDay(dayOf(time), { weekday: 'short', month: 'short', day: 'numeric' });

function RoutineOverTime({ personId, routineId }) {
  const { trendsRangeWeeks: weeks, setTrendsRange } = useAppState();
  const { account, people } = useAuth();
  const unit = account?.defaultUnit || 'lb';
  const navigate = useNavigate();
  const location = useLocation();
  const inTrends = location.pathname.startsWith(TRENDS_PATH);
  const home = inTrends ? TRENDS_PATH : ROUTINES_PATH;
  const pathTo = inTrends ? trendsRoutinePath : routineReportPath;
  const goBack = useGoBack(home);
  const keepPlace = useKeepPlace();
  const catalogById = useCatalogById();
  const { historyWindow } = useHistoryWindow(personId);
  const windowStart = historyWindow?.windowStart ?? null;
  const { routine, listed, done, inPeriod, period, exercises, others, styles, loading, unavailable, isFetching, updatedAt } =
    useRoutineTrends(personId, routineId, weeks);
  const who = useWhoHasIt(personId, routineId, { enabled: routine != null });
  const [picked, setPicked] = useState(() => location.state?.pickedBar ?? null);
  const [showingEach, setShowingEach] = useState(() => location.state?.showingEach ?? false);
  const [choosing, setChoosing] = useState(false);
  useOpensAtTop(done != null);

  const back = <BackLink onClick={goBack}>&larr; {inTrends ? 'Trends' : 'Routines'}</BackLink>;
  const page = (content) => (
    <div>
      {back}
      <RefreshIndicator show={isFetching && !loading} />
      <div className="trends-page">{content}</div>
    </div>
  );

  function leave(path, state) {
    keepPlace({ pickedBar: picked, showingEach });
    navigate(path, { state });
  }

  if (loading) {
    return page(
      <div data-testid="trends-routine-skeleton" className="trends-page">
        <Skeleton width="100%" height={76} radius={16} />
        <Skeleton width="100%" height={44} radius={12} />
        <Skeleton width="100%" height={240} radius={16} />
        <Skeleton width="100%" height={320} radius={16} />
      </div>,
    );
  }
  if (!done && unavailable) {
    return page(
      <EmptyState
        icon={IconTrendingUp}
        title="Trends need a connection"
        body="This person’s workouts haven’t downloaded to this device yet. You can still log sets; once they download, Trends works offline too."
      />,
    );
  }
  if (!done && !routine) {
    return page(
      listed ? (
        <EmptyState icon={IconClipboardList} title="This routine isn't in your list." body="It may have been deleted." />
      ) : (
        <EmptyState
          icon={IconClipboardList}
          title="Routines need a connection the first time."
          body="You can still log any exercise from the Log tab."
        />
      ),
    );
  }

  const name = done?.name ?? routine.name;
  const exerciseTotal = routine ? exerciseCount(routine) : done.times[0].entries.length;
  const length = formatRunLength(averageSeconds(inPeriod));
  const changeable = others.some((entry) => entry.routineId !== routineId);
  const head = (
    <div className={`exercise-head${name.length > 34 ? ' is-long' : ''}`}>
      <RoutineTile entry={done ?? { routine, times: [] }} catalogById={catalogById} large />
      <div className="exercise-head-text">
        <h2 className={changeable ? 'sr-only' : 'routine-head-name'}>{name}</h2>
        {changeable && (
          <button
            type="button"
            className="exercise-select pressable pressable-subtle"
            aria-label="Choose a routine"
            aria-describedby="routine-over-time-name"
            aria-haspopup="dialog"
            onClick={() => setChoosing(true)}
          >
            <span id="routine-over-time-name" className="exercise-select-name">
              {name}
            </span>
            <IconChevronDown size={18} />
          </button>
        )}
        <p>
          {routine
            ? <Dotted parts={[isTimedRoutine(routine) ? 'Timed' : 'Self-paced', plural(exerciseTotal, 'exercise'), length && `about ${length}`]} />
            : 'No longer in your routines'}
        </p>
      </div>
    </div>
  );
  const whoHasIt = <WhoHasIt {...who} shared={(people?.length ?? 0) > 1} />;
  const openRoutine = routine && (
    <Card as="section" flush className="trends-links">
      <button type="button" className="pressable pressable-subtle" onClick={() => leave(routinePagePath(routineId), { from: 'progress' })}>
        <IconClipboardList size={20} />
        <span>Open this routine</span>
        <IconChevronRight size={16} />
      </button>
    </Card>
  );

  if (!done) {
    return page(
      <>
        {head}
        <NeverHere routine={routine} account={account} historyWindow={historyWindow} others={who.others} />
        {whoHasIt}
        {openRoutine}
      </>,
    );
  }

  const openDates = (range) => leave('/app/history', { historyDates: { ...range, backTo: name } });
  const openTime = (time) => openDates({ from: dayOf(time), to: dayOf(time) });
  const openExercise = (exerciseId) => leave(trendsExercisePath(exerciseId), { from: 'routine' });
  const hidden = (historyWindow?.hiddenSessions ?? 0) > 0;
  const rows = withWords(exercises, unit, styles);

  return page(
    <>
      <OfflineDataNotice updatedAt={updatedAt} />
      {head}
      <PeriodToggle
        weeks={weeks}
        windowStart={windowStart}
        onChange={(value) => {
          setPicked(null);
          setTrendsRange(value);
        }}
      />
      <HistoryWindowHeading
        plan={account?.plan}
        historyWindow={historyWindow}
        period={period.all ? undefined : `Last ${weeks} weeks`}
      />
      <div className="routine-columns">
        <Card as="section" size="dense" className="activity-card" data-testid="routine-times">
          {inPeriod.length > 0 ? (
            <HowOften
              period={period}
              inPeriod={inPeriod}
              timesHere={done.times.length}
              windowStart={windowStart}
              named={!(windowStart && hidden)}
              picked={picked}
              onPick={setPicked}
              onOpenDates={openDates}
            />
          ) : (
            <div className="trends-none">
              <h2>Not done in the last {period.all ? '5 years' : `${weeks} weeks`}</h2>
              <p>The last time was {formatDay(period.lastWorkout)}.</p>
              {!period.all && (
                <Button variant="secondary" onClick={() => setTrendsRange(ALL_WEEKS)}>
                  {windowStart ? `See ${windowLabel(windowStart)}` : 'See everything'}
                </Button>
              )}
            </div>
          )}
        </Card>
        {rows.length > 0 && <Exercises rows={rows} period={periodWords(period, windowStart)} catalogById={catalogById} onOpen={openExercise} />}
        {inPeriod.length > 1 && (
          <EachTime times={inPeriod} showingAll={showingEach} onShowAll={() => setShowingEach(true)} onOpen={openTime} />
        )}
        {whoHasIt}
        {openRoutine}
      </div>
      {choosing && (
        <RoutinesSheet
          title="Choose a routine"
          routines={others}
          weeks={weeks}
          windowStart={windowStart}
          catalogById={catalogById}
          styles={styles}
          unit={unit}
          onOpen={(id) => {
            setChoosing(false);
            if (id !== routineId) navigate(pathTo(id), { replace: true, state: location.state?.from ? { from: location.state.from } : null });
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </>,
  );
}

// None of its times are on this device. The routine list's own count says whether there are any at all: on Free they
// can be behind the window, and a copy of History from before it named routines by id has them without saying so.
function NeverHere({ routine, account, historyWindow, others }) {
  if (routine.timesDone > 0) {
    const windowStart = historyWindow?.windowStart ?? null;
    return (
      <EmptyState
        icon={IconClipboardList}
        title={windowStart ? `Not done in ${windowLabel(windowStart)}` : 'Its times haven’t downloaded yet'}
        body={windowStart ? 'Earlier training is part of your full history.' : 'They show here after the next sync.'}
        action={windowStart ? <HistoryWindowNotice plan={account?.plan} historyWindow={historyWindow} /> : undefined}
      />
    );
  }
  return (
    <EmptyState
      icon={IconClipboardList}
      title={others.length > 0 && others.every((o) => !o.lastDoneAt) ? 'Nobody has done this yet' : 'Not done yet'}
      body="Start it from Routines, and each time you do it shows here."
    />
  );
}

// `named`: false where the History window's heading has already named the period, on Free.
function HowOften({ period, inPeriod, timesHere, windowStart, named, picked, onPick, onOpenDates }) {
  const bar = period.bars.slice(-period.barsInView).find((b) => b.from === picked) ?? null;
  const comparison = routineComparison(period, { timesHere, windowStart });
  const latest = inPeriod[0];
  const count = inPeriod.length;
  const figure = useArrival((play, el) => growBars(play, el.closest('.card')), { slower: CHART_PACE });
  return (
    <>
      <div className="trends-card-head">
        <h2 className="trends-card-title">{named ? capitalized(periodWords(period, windowStart)) : 'How often'}</h2>
        <ChartHelp help={ROUTINE_TIMES_HELP} />
      </div>
      <p ref={figure} className="trends-figure" key={period.weeks} data-testid="routine-count">
        {count}
        <small> {count === 1 ? 'time' : 'times'}</small>
      </p>
      {comparison && <Comparison words={comparison} dashed={false} />}
      <ActivityBars period={period} spec={TIMES} picked={bar?.from ?? null} onPick={onPick} marks={!period.monthly} />
      <button
        type="button"
        className="chart-reading"
        disabled={bar?.workoutCount === 0}
        aria-live="polite"
        onClick={() => onOpenDates(bar ? { from: bar.from, to: bar.to } : { from: dayOf(latest), to: dayOf(latest) })}
      >
        <span className="chart-reading-text">
          <b>{bar ? barName(bar, period.monthly) : 'Last time'}</b>{' '}
          {bar ? (bar.workoutCount ? timesText(bar.workoutCount).toLowerCase() : 'not done') : weekdayOf(latest)}
          {!bar && <span className="chart-reading-more"> &middot; {plural(setCount(latest), 'set')}</span>}
        </span>
        {bar?.workoutCount !== 0 && <IconChevronRight size={16} />}
      </button>
    </>
  );
}

function Exercises({ rows, period, catalogById, onOpen }) {
  const up = upCount(rows);
  const list = (shown) => (
    <ul className="trends-rows">
      {shown.map((row) => (
        <ExerciseRow
          key={row.exerciseId}
          exercise={row}
          catalogById={catalogById}
          detail={<Change words={row.words} />}
          end={row.words.series.length ? <Sparkline series={row.words.series} /> : <IconChevronRight size={16} />}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
  const current = rows.filter((row) => row.current);
  const gone = rows.filter((row) => !row.current);
  return (
    <Card as="section" flush className="trends-list routine-exercises" data-testid="routine-exercises">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Exercises in this routine</h2>
        <ChartHelp help={ROUTINE_EXERCISES_HELP} />
      </div>
      {up && (
        <p className="trends-list-note">
          <b className="is-better">
            {up.up} of {up.of}
          </b>{' '}
          {up.up === 1 ? 'is' : 'are'} up {period.startsWith('since') ? period : `over the ${period}`}
        </p>
      )}
      {current.length > 0 && list(current)}
      {gone.length > 0 && (
        <>
          <h3 className="trends-card-title trends-list-heading">No longer in it</h3>
          {list(gone)}
        </>
      )}
    </Card>
  );
}

function EachTime({ times, showingAll, onShowAll, onOpen }) {
  return (
    <Card as="section" flush className="trends-list" data-testid="routine-each-time">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Each time</h2>
      </div>
      <ul className="trends-rows">
        {(showingAll ? times : times.slice(0, SHOWN_TIMES)).map((time) => (
          <li key={time.id ?? 'live'}>
            <button type="button" className="trends-row pressable pressable-subtle" onClick={() => onOpen(time)}>
              <span className="trends-row-text">
                <span className="trends-row-name">{weekdayOf(time)}</span>{' '}
                <span className="trends-row-detail">
                  <Dotted
                    parts={[plural(time.entries.length, 'exercise'), plural(setCount(time), 'set'), formatRunLength(time.seconds)]}
                  />
                </span>
              </span>
              <IconChevronRight size={16} />
            </button>
          </li>
        ))}
      </ul>
      {!showingAll && times.length > SHOWN_TIMES && (
        <button type="button" className="trends-list-all pressable" onClick={onShowAll}>
          All {times.length} times <IconChevronDown size={16} />
        </button>
      )}
    </Card>
  );
}
