import { useArrival } from '../../hooks/useArrival';
import Card from '../shared/Card';
import ChartHelp from '../shared/ChartHelp';
import Facts from '../shared/Facts';
import { IconChevronRight, IconFlame } from '../shared/icons';
import ActivityBars, { barName } from './ActivityBars';
import MetricTiles from './MetricTiles';
import { weeklyMetricHelp } from './chartHelp';
import { capitalized, comparisonWords, periodWords, streakWords } from './periodWords';
import { WEEKLY_METRICS, metricBrief, metricParts, metricReading, metricValue, weeklyMetricSpec } from './weeklyMetrics';
import { CHART_PACE, growBars } from './chartMotion';

// The chart that leads Trends: one number for the period, how it compares with the time before it, the weeks it is
// made of, and the five ways to count it. Tapping a bar reads it; the line under the chart opens its workouts.

// "↑ 3 more than the 12 weeks before", with the dashed line's key after it. Up is green and down is plain: training
// less is a fact, not a warning. `twoLines`: on the narrowest phones some measures' words need a second line and some
// don't, so all of them keep room for it, and the chart stays put as the tiles are tapped.
export function Comparison({ words, dashed = false, twoLines = false }) {
  const cut = words.rest.lastIndexOf(' ') + 1;
  return (
    <p className={`activity-comparison${twoLines ? ' has-two-lines' : ''}`}>
      {words.direction && (
        <>
          <b className={words.direction === 'up' ? 'is-better' : undefined}>
            <span aria-hidden="true">{words.direction === 'up' ? '↑' : '↓'} </span>
            {words.amount}
          </b>{' '}
        </>
      )}
      {dashed ? (
        <>
          {words.rest.slice(0, cut)}
          <span className="activity-key">
            {words.rest.slice(cut)}
            <i aria-hidden="true" />
          </span>
        </>
      ) : (
        words.rest
      )}
    </p>
  );
}

export default function ActivityCard({
  period,
  overview,
  metric,
  onMetric,
  unit,
  windowStart,
  // The History window's heading already names the period right above the card, on Free.
  named = true,
  picked,
  onPick,
  onOpenDates,
  onStreak,
}) {
  const spec = weeklyMetricSpec(metric);
  const ref = useArrival(growBars, { slower: CHART_PACE });
  const { bars, monthly } = period;
  const bar = bars.slice(-period.barsInView).find((b) => b.from === picked) ?? bars[bars.length - 1];
  const isNow = bar === bars[bars.length - 1];
  const previous = bars[bars.length - 2];
  const noun = monthly ? 'month' : 'week';
  const total = metricParts(spec, metricValue(spec, period.totals), unit);

  return (
    <Card ref={ref} as="section" size="dense" className="activity-card" data-testid="activity-card">
      <div className="trends-card-head">
        <h2 className="trends-card-title">{named && capitalized(periodWords(period, windowStart))}</h2>
        {overview.currentStreakWeeks > 0 && (
          <button type="button" className="streak-pill pressable" aria-haspopup="dialog" onClick={onStreak}>
            <IconFlame size={15} />
            {streakWords(overview)}
          </button>
        )}
        <ChartHelp help={weeklyMetricHelp(metric)} />
      </div>
      <p className="trends-figure" key={`${metric} ${period.weeks}`} data-testid="activity-total">
        {total.value}
        {total.unit && <small> {total.unit}</small>}
      </p>
      <Comparison words={comparisonWords(period, spec, unit)} dashed={metricValue(spec, period.before) > 0} twoLines={period.before != null} />

      <ActivityBars period={period} spec={spec} unit={unit} picked={bar.from} onPick={onPick} />

      <button
        type="button"
        className="chart-reading"
        disabled={bar.workoutCount === 0}
        aria-live="polite"
        onClick={() => onOpenDates({ from: bar.from, to: bar.to })}
      >
        <span className="chart-reading-text">
          <Facts
            parts={[
              <span key="now">
                <b>{isNow ? `This ${noun}` : barName(bar, monthly)}</b> {metricReading(spec, metricValue(spec, bar), unit)}
              </span>,
              isNow && metricValue(spec, previous) > 0 && (
                <span key="before" className="chart-reading-more">
                  last {noun} {metricBrief(spec, metricValue(spec, previous), unit)}
                </span>
              ),
            ]}
          />
        </span>
        {bar.workoutCount > 0 && <IconChevronRight size={16} />}
      </button>

      <MetricTiles
        ariaLabel="What the chart counts"
        value={Object.keys(WEEKLY_METRICS).find((key) => WEEKLY_METRICS[key] === spec)}
        onChange={onMetric}
        options={Object.entries(WEEKLY_METRICS).map(([value, { label }]) => {
          const amount = metricValue(weeklyMetricSpec(value), period.totals);
          return { value, label, number: metricBrief(weeklyMetricSpec(value), amount, unit), empty: amount === 0 };
        })}
      />
    </Card>
  );
}
