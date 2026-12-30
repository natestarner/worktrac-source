import { useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useArrival } from '../../hooks/useArrival';
import { useCatalogById } from '../../hooks/useCatalogById';
import { useExerciseProgress } from '../../hooks/useExerciseProgress';
import { useGoBack } from '../../hooks/useGoBack';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { useKeepPlace, useOpensAtTop } from '../../hooks/useListScroll';
import { resolveExerciseId } from '../../lib/exerciseIdMap';
import { formatDay } from '../../utils/dateRange';
import { formatDateLabel, formatRestTime } from '../../utils/datetime';
import { formatDistance, hasDistance } from '../../utils/distance';
import { distanceMeasure, isWorkingSet } from '../../utils/formulas';
import { exerciseMuscles, muscleName } from '../../utils/muscles';
import { ALL_WEEKS } from '../../utils/trendsPeriod';
import { ExercisePreviewSheet } from '../exercise/ExercisePreview';
import CappedSetPills from '../log/CappedSetPills';
import LastWorkoutNote from '../log/LastWorkoutNote';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import ChartHelp from '../shared/ChartHelp';
import EmptyState from '../shared/EmptyState';
import ExerciseSelect from '../shared/ExerciseSelect';
import ExerciseThumb from '../shared/ExerciseThumb';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import PrBadge from '../shared/PrBadge';
import RefreshIndicator from '../shared/RefreshIndicator';
import Skeleton from '../shared/Skeleton';
import { windowHeading, windowLabel } from '../shared/historyWindowCopy';
import { IconChevronRight, IconClock, IconInfo, IconNote, IconTrendingUp } from '../shared/icons';
import Dotted from './Dotted';
import ExerciseLine from './ExerciseLine';
import ExerciseRecords from './ExerciseRecords';
import MetricTiles from './MetricTiles';
import PeriodToggle from './PeriodToggle';
import RepBests from './RepBests';
import { exerciseTrendHelp } from './chartHelp';
import { changeWords, exerciseViews, setWeight } from './exerciseChart';
import { PROGRESS_FROM, TRENDS_PATH, exerciseIdFromParam, trendsExercisePath } from './trendsRoutes';
import { CHART_PACE, drawLine } from './chartMotion';

// One exercise over time: a page of Trends. Opened from the list there, a muscle, "Worth a look", or a PRs or History
// row. Everything on it is read off the History this device holds (useExerciseProgress), so it works
// with no signal once History is here.
export default function TrendsExercisePage() {
  const { activePersonId } = useAppState();
  const { exerciseId } = useParams();
  // An exercise created offline has a new id once it syncs; its old address still opens it.
  const id = resolveExerciseId(exerciseIdFromParam(exerciseId));
  // Another person's, or another exercise's, page starts fresh: nothing picked, no sheet open.
  return <ExercisePage key={`${activePersonId} ${id}`} personId={activePersonId} exerciseId={id} />;
}

function PageSkeleton() {
  return (
    <div data-testid="trends-exercise-skeleton" className="trends-page">
      <Skeleton width="100%" height={76} radius={16} />
      <Skeleton width="100%" height={44} radius={12} />
      <Skeleton width="100%" height={380} radius={16} />
      <Skeleton width="100%" height={300} radius={16} />
    </div>
  );
}

// "3 sets" and "best 135 lb × 8": what was done that day, beside the way to all of it.
function workoutParts({ sets, ...point }, kind, unit) {
  const count = `${sets.length} ${sets.length === 1 ? 'set' : 'sets'}`;
  if (kind === 'distance') {
    const far = sets.filter(hasDistance).sort((a, b) => distanceMeasure(b) - distanceMeasure(a) || a.durationSeconds - b.durationSeconds)[0];
    if (far) return [count, `${formatDistance(far.distance, far.distanceUnit)} in ${formatRestTime(far.durationSeconds)}`];
  }
  if (kind === 'time' || kind === 'distance') return [count, `best ${formatRestTime(point.bestHoldSeconds ?? 0)}`];
  if (kind === 'assisted' && point.weightLb > 0) return [count, `${setWeight(point.weightLb, unit)} help × ${point.reps}`];
  if (point.weightLb > 0) return [count, `best ${setWeight(point.weightLb, unit)} × ${point.reps}`];
  return [count, `best ${point.reps} ${point.reps === 1 ? 'rep' : 'reps'}`];
}

function ExercisePage({ personId, exerciseId }) {
  const { trendsRangeWeeks: weeks, setTrendsRange, trendsExerciseMetric, setTrendsExerciseMetric } = useAppState();
  const { account } = useAuth();
  const unit = account?.defaultUnit || 'lb';
  const navigate = useNavigate();
  const location = useLocation();
  const from = PROGRESS_FROM[location.state?.from];
  const goBack = useGoBack(TRENDS_PATH);
  const keepPlace = useKeepPlace();
  const catalogById = useCatalogById();
  const { historyWindow } = useHistoryWindow(personId);
  const windowStart = historyWindow?.windowStart ?? null;
  const freePeriod = windowStart ? windowHeading(windowStart).toLowerCase() : null;
  const { progress, charted, recent, records, repBests, all, next, style, loading, unavailable, isFetching, updatedAt } = useExerciseProgress(
    personId,
    exerciseId,
    weeks,
  );
  // The workout read on the line, by its session; the latest until one is picked.
  const [picked, setPicked] = useState(() => location.state?.pickedWorkout ?? null);
  const [showingAbout, setShowingAbout] = useState(false);

  useOpensAtTop(progress != null);

  const choices = useMemo(
    () => all.map((row) => ({ ...catalogById.get(row.exerciseId), id: row.exerciseId, name: row.exerciseName })),
    [all, catalogById],
  );

  const back = (
    <BackLink onClick={from ? goBack : () => navigate(TRENDS_PATH, { replace: true })}>&larr; {from ?? 'Trends'}</BackLink>
  );
  if (loading) {
    return (
      <div>
        {back}
        <PageSkeleton />
      </div>
    );
  }
  const exercise = catalogById.get(exerciseId);
  if (!progress) {
    return (
      <div>
        {back}
        {unavailable ? (
          <EmptyState
            icon={IconTrendingUp}
            title="Trends need a connection"
            body="This person’s workouts haven’t downloaded to this device yet. You can still log sets; once they download, Trends works offline too."
          />
        ) : (
          <EmptyState
            icon={IconTrendingUp}
            title={`Nothing logged for ${exercise?.name ?? 'this exercise'}`}
            body={freePeriod ? `Trends shows the ${freePeriod}.` : 'Its progress shows up here once it is in a workout.'}
          />
        )}
      </div>
    );
  }

  const { name, kind } = progress;
  const views = exerciseViews(progress, unit, style);
  // The chosen view is one preference for every exercise. One that means nothing here shows the first instead, and
  // the preference stays as it was for the next exercise that has it.
  const view = views.find((v) => v.value === trendsExerciseMetric) ?? views[0];
  const points = progress.points.map((p) => ({ ...p, value: view.plot(p) })).filter((p) => p.value != null);
  const found = points.findIndex((p) => p.sessionId === picked);
  const at = found < 0 ? points.length - 1 : found;
  const point = points[at];
  // With nothing on the line, the latest workout of it in the range all the same, if it was done.
  const uncharted = point ? null : progress.done[progress.done.length - 1];
  const rangeWords = weeks === ALL_WEEKS ? '5 years' : `${weeks} weeks`;

  const openExercise = (nextId) => navigate(trendsExercisePath(nextId), { replace: true, state: location.state?.from ? { from: location.state.from } : null });
  function openHistory(state) {
    keepPlace({ pickedWorkout: picked });
    // From Log, History is still a look on the way back to it: a past workout being edited stays open there.
    navigate('/app/history', { state: location.state?.from === 'log' ? { ...state, from: 'log' } : state });
  }
  const openDates = (range) => openHistory({ historyDates: { ...range, backTo: name } });

  const muscles = exerciseMuscles(exercise);
  const worked = [...muscles.primary, ...muscles.secondary].map(muscleName).filter(Boolean).slice(0, 3);

  return (
    <div>
      {back}
      <RefreshIndicator show={isFetching} />
      <div className="trends-page">
        <OfflineDataNotice updatedAt={updatedAt} />
        <div className={`exercise-head${name.length > 34 ? ' is-long' : ''}`}>
          <ExerciseThumb exercise={exercise ?? { id: exerciseId, name }} large />
          <div className="exercise-head-text">
            <h2 className="sr-only">{name}</h2>
            <ExerciseSelect exercises={choices} value={exerciseId} onChange={openExercise} />
            {worked.length > 0 && <p>{worked.join(', ')}</p>}
          </div>
        </div>
        <PeriodToggle
          weeks={weeks}
          windowStart={windowStart}
          onChange={(value) => {
            setPicked(null);
            setTrendsRange(value);
          }}
        />
        <div className="trends-columns">
          <Card as="section" size="dense" className="activity-card" data-testid="exercise-progress">
            {point ? (
              <ExerciseChart
                points={points}
                at={at}
                view={view}
                views={views}
                kind={kind}
                unit={unit}
                weeks={weeks}
                onPick={(i) => setPicked(points[i].sessionId)}
                onView={setTrendsExerciseMetric}
                onOpenDates={openDates}
              />
            ) : (
              <div className="trends-none">
                {uncharted ? (
                  <>
                    <h2>Nothing to chart {charted ? `in the last ${rangeWords}` : 'yet'}</h2>
                    <p>{whyNotCharted(uncharted)}</p>
                  </>
                ) : (
                  <>
                    <h2>Not done in the last {rangeWords}</h2>
                    <p>The last time was {formatDay(progress.lastWorkout)}.</p>
                  </>
                )}
                {weeks !== ALL_WEEKS && (charted || !uncharted) && (
                  <Button variant="secondary" onClick={() => setTrendsRange(ALL_WEEKS)}>
                    {windowStart ? `See ${windowLabel(windowStart)}` : 'See everything'}
                  </Button>
                )}
              </div>
            )}
          </Card>
          <div className="trends-column">
            <RecentWorkouts
              workouts={recent}
              count={progress.workoutCount}
              kind={kind}
              style={style}
              period={freePeriod}
              onOpenDates={openDates}
              // At the workout read on the chart, if one was picked: what came before and after it.
              onOpenAll={() =>
                openHistory({
                  historyExerciseFilter: { exerciseId, exerciseName: name, fromTrends: true },
                  ...(picked != null && { historyRevealSessionId: picked }),
                })
              }
            />
            <ExerciseRecords
              progress={progress}
              records={records}
              unit={unit}
              style={style}
              period={freePeriod}
              onOpenDates={openDates}
            />
            <RepBests bests={repBests} unit={unit} period={freePeriod} onOpenDates={openDates} />
            <Card as="section" flush className="trends-links">
              <button type="button" className="pressable pressable-subtle" aria-haspopup="dialog" onClick={() => setShowingAbout(true)}>
                <IconInfo size={20} />
                <span>Muscles and video</span>
                <IconChevronRight size={16} />
              </button>
            </Card>
            {next && (
              <button type="button" className="card trends-next pressable pressable-subtle" onClick={() => openExercise(next.exerciseId)}>
                <ExerciseThumb exercise={catalogById.get(next.exerciseId) ?? { id: next.exerciseId, name: next.name }} />
                <span className="trends-row-text">
                  <span className="trends-card-title">Next exercise</span>{' '}
                  <span className="trends-row-name">{next.name}</span>
                </span>
                <IconChevronRight size={18} />
              </button>
            )}
          </div>
        </div>
      </div>
      {showingAbout && <ExercisePreviewSheet exerciseId={exerciseId} exerciseName={name} onClose={() => setShowingAbout(false)} />}
    </div>
  );
}

// The last few times it was done, set by set, each opening its workout, then the way to all of them. Under the chart
// (Nate, 2026-12-29: "lead with the chart"), over the records.
function RecentWorkouts({ workouts, count, kind, style, period, onOpenDates, onOpenAll }) {
  if (workouts.length === 0) return null;
  return (
    <Card as="section" flush className="trends-list recent-workouts" data-testid="recent-workouts">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Recent workouts</h2>
      </div>
      <ul className="trends-rows">
        {workouts.map(({ sessionId, date, isPr, note, sets }) => (
          <li key={sessionId}>
            <button type="button" className="recent-workout pressable pressable-subtle" onClick={() => onOpenDates({ from: date, to: date })}>
              <b>{dayLabel(date)}</b>
              {isPr && (
                <span role="img" aria-label="New PR">
                  <PrBadge glyph={RECORD_GLYPH[kind] ?? 'est1rm'} size={12} pill />
                </span>
              )}
              <span className="sr-only">See workout</span>
              <IconChevronRight size={16} />
            </button>
            {note && (
              <p className="recent-workout-note">
                <IconNote size={13} />
                <span>{note}</span>
              </p>
            )}
            <CappedSetPills sets={sets} distanceStyle={style} />
          </li>
        ))}
      </ul>
      {count > workouts.length && (
        <div className="trends-links">
          <button type="button" className="pressable pressable-subtle" onClick={onOpenAll}>
            <IconClock size={20} />
            <span>{period ? `All ${count} from the ${period}` : `All ${count} workouts`}</span>
            <IconChevronRight size={16} />
          </button>
        </div>
      )}
    </Card>
  );
}

// Why a workout that was done has no place on the chart, by what its sets are missing.
function whyNotCharted({ date, sets }) {
  const working = sets.filter(isWorkingSet);
  const day = formatDay(date);
  if (working.length === 0) return `Last done ${day}, as a warm-up. Warm-ups aren’t charted.`;
  const missing = working.some((s) => s.weightNotRecorded) ? 'weight' : 'reps';
  return `Last done ${day}, with no ${missing} saved. Add ${missing === 'reps' ? 'them' : 'it'} to see progress here.`;
}

const RECORD_GLYPH = { distance: 'longestDistance', time: 'longestTime' };

// What stands beside the number: its unit, then the measure unless the unit already says it.
const figureWords = (view, unit) => `${unit ? ` ${unit}` : ''}${view.title === unit ? '' : ` ${view.title}`}`;

// The line with its reading: the workout picked, how it compares with the first in view, its note, and the way to it.
function ExerciseChart({ points, at, view, views, kind, unit, weeks, onPick, onView, onOpenDates }) {
  const point = points[at];
  const first = points[0];
  const { value, unit: said } = view.say(point.value);
  const change = at > 0 ? changeWords(view, first.value, point.value) : null;
  let comparison;
  if (points.length === 1) comparison = 'One workout here so far. Log it again to start the line.';
  else if (at === 0) comparison = 'The first on the chart.';
  else if (!change) comparison = `Same as ${formatDay(first.date)}`;
  else {
    comparison = (
      <>
        <b className={change.better ? 'is-better' : undefined}>
          <span aria-hidden="true">{change.better ? '↑' : '↓'} </span>
          {change.text}
        </b>{' '}
        than {formatDay(first.date)}
      </>
    );
  }
  const figure = useArrival((play, el) => drawLine(play, el.closest('.card'), Number(String(view.say(first.value).value).replaceAll(',', '')) || 0), { slower: CHART_PACE });
  return (
    <>
      <div className="trends-card-head">
        <h2 className="trends-card-title">
          {at === points.length - 1 ? `Latest · ${formatDay(point.date)}` : formatDay(point.date, dayWords(point.date))}
        </h2>
        {point.isPr && (
          <span className="new-record">
            <PrBadge glyph={RECORD_GLYPH[kind] ?? 'est1rm'} size={14} />
            New PR
          </span>
        )}
        <ChartHelp help={exerciseTrendHelp(view.value)} />
      </div>
      <div className="trends-figure-room">
        <p ref={figure} className="trends-figure" data-testid="exercise-figure">
          {value}
          <small>{figureWords(view, said)}</small>
        </p>
        {/* The other measures, unseen: they hold the room the tallest needs, so the chart stays put whichever is picked. */}
        {views.map((v) => {
          const n = v.plot(point);
          if (v.value === view.value || n == null) return null;
          const other = v.say(n);
          return (
            <p key={v.value} className="trends-figure" aria-hidden="true" data-value={other.value}>
              <small data-value={figureWords(v, other.unit)} />
            </p>
          );
        })}
      </div>
      <p className="activity-comparison">{comparison}</p>
      <ExerciseLine key={`${view.value} ${weeks}`} points={points} view={view} picked={at} onPick={onPick} />
      {point.note && <LastWorkoutNote key={point.sessionId} note={point.note} about="note from this workout" />}
      <button type="button" className="chart-reading" onClick={() => onOpenDates({ from: point.date, to: point.date })}>
        <span className="chart-reading-more"><Dotted parts={workoutParts(point, kind, unit)} /></span>{' '}
        <b className="chart-link">See workout</b>
        <IconChevronRight size={16} />
      </button>
      <MetricTiles
        ariaLabel="Exercise metric"
        value={view.value}
        onChange={onView}
        options={views.map((v) => {
          const n = v.plot(point);
          return { value: v.value, label: v.label, number: n == null ? '–' : (v.brief?.(n) ?? v.say(n).value), empty: n == null };
        })}
      />
    </>
  );
}

// "Today" and "Yesterday", else the day as the chart says it.
function dayLabel(date) {
  const label = formatDateLabel(date);
  return label === 'Today' || label === 'Yesterday' ? label : formatDay(date, dayWords(date));
}

const dayWords = (date) => ({
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  ...(date.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }),
});

