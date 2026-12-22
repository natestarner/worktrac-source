import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dateAxisFormatter } from '../../utils/datetime';
import { convertWeight } from '../../utils/formulas';
import SegmentedToggle from '../shared/SegmentedToggle';
import ChartHelp from '../shared/ChartHelp';
import { weeklyMetricHelp } from './chartHelp';
import { WEEKLY_METRIC_OPTIONS, countNoun, weeklyMetricSpec, weeklyMetricTitle } from './weeklyMetrics';

// One switchable bar chart rather than five stacked ones -- Trends is used mid-workout on a
// phone, and three more full-height charts would push the exercise section off the screen.
// "Workouts" was the fourth of those stacked charts until it moved in here; it was never a
// different kind of chart, just a different column of the same `overview.weeks` row.
//
// The metric table itself now lives in weeklyMetrics.js -- see the note there for why.

// Exported for tests only. The chart body around it can't be asserted in jsdom (recharts'
// ResponsiveContainer has no layout there -- see .claude/rules/trends.md), but the tooltip is
// plain DOM, and it's where the crash was.
export function ChartTooltip({ active, payload, metric, defaultUnit }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const spec = weeklyMetricSpec(metric);
  const value = Math.round(point.metricValue);
  // Time is charted in minutes but said in its own words ("45 sec", "1 hr 12 min"), from the
  // week's raw seconds rather than the rounded bar height.
  const reading = spec.formatValue
    ? spec.formatValue(point[spec.dataKey])
    : `${value} ${spec.isWeight ? defaultUnit : countNoun(spec, value)}`;
  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-md)',
        padding: '8px 12px',
        fontSize: 13,
        boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 2 }}>{dateAxisFormatter([point.weekStart])(point.weekStart)}</div>
      <div style={{ color: 'var(--color-muted)' }}>
        {reading}
      </div>
    </div>
  );
}

export default function WeeklyMetricChart({ weeks, metric, onMetricChange, defaultUnit }) {
  const spec = weeklyMetricSpec(metric);
  // Only the weight metric converts -- sets and reps are counts, and running them through
  // convertWeight would silently scale them by 2.2 for a kg household.
  const data = weeks.map((w) => ({
    ...w,
    // `?? 0`: a week from a server or cache older than the field reads as no time, not a gap.
    metricValue: spec.isWeight
      ? convertWeight(w[spec.dataKey], 'lb', defaultUnit)
      : spec.toChart
        ? spec.toChart(w[spec.dataKey] ?? 0)
        : w[spec.dataKey],
  }));
  const axis = roundAxis(Math.max(0, ...data.map((d) => Number(d.metricValue) || 0)));

  return (
    <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 16, padding: '16px 12px 8px' }}>
      {/* The "?" is the last item in the header on every chart. It opens a sheet (ChartHelp), so
          nothing below it -- here, the metric switcher -- is ever covered by an open explanation. */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0 8px 8px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-muted)' }}>
          {spec.isWeight
            ? `${spec.label} lifted per week (${defaultUnit})`
            : spec.unit
              ? `${weeklyMetricTitle(spec)} (${spec.unit})`
              : weeklyMetricTitle(spec)}
        </div>
        <ChartHelp help={weeklyMetricHelp(metric)} />
      </div>
      {/* Its own full-width row, and `fill`, for the reason SegmentedToggle's header gives: past
          ~3 options the pills at intrinsic padding stop fitting an iPhone-portrait card. At three
          they shared the header row with the "?" and fit; the fourth pushed that pair to ~334px
          against a 303px row at 375px, which put the "?" outside the card's right border. `.seg`
          cannot wrap, so it overflows rather than reflowing -- measured, not predicted.
          `.seg-fill`'s tighter pill padding is what buys the room back, and its items floor at
          their own label width, so the four stay on ONE line at every iPhone-portrait width Apple
          still ships (375px and up) instead of splitting two-and-two. At 320px -- the 2016 SE --
          they fit at the natural font but with less margin than separates one platform's
          substitute font from another's, so that width is allowed to wrap; `.seg-fill` does it
          gracefully and nothing overflows. This also matches the exercise switcher directly below
          it, which is five pills solving the same problem the same way. */}
      {/* No side inset, unlike the title row above. The pills need every pixel the card will give
          them at 320px, and 8px a side is ~7% of the usable width there -- enough, measured, to
          decide whether the four fit on one line under a wide font. It also lines the control up
          with the chart body below, which is full-bleed to the card's padding for the same
          reason. */}
      <div style={{ padding: '0 0 8px' }}>
        <SegmentedToggle options={WEEKLY_METRIC_OPTIONS} value={metric} onChange={onMetricChange} ariaLabel="Weekly metric" fill />
      </div>
      <ResponsiveContainer width="100%" height={160}>
        <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <XAxis
            dataKey="weekStart"
            tickFormatter={dateAxisFormatter(weeks.map((w) => w.weekStart))}
            tick={{ fontSize: 11, fill: 'var(--color-muted)' }}
            axisLine={{ stroke: 'var(--color-border)' }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={[0, axis.top]}
            ticks={axis.ticks}
            allowDecimals={false}
            tick={{ fontSize: 11, fill: 'var(--color-muted)' }}
            axisLine={false}
            tickLine={false}
            width={44}
          />
          <Tooltip
            content={<ChartTooltip metric={metric} defaultUnit={defaultUnit} />}
            cursor={{ fill: 'var(--color-subtle-bg)' }}
          />
          <Bar dataKey="metricValue" fill="var(--color-accent)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// Round ticks with the top rounded up (Duet loop 5, N25): 0, 10, 20, 30, 40 rather than whatever
// recharts derives from the tallest bar. Four or five steps of 1, 2, 2.5 or 5 times a power of ten;
// an empty range keeps a 0-4 axis so the chart still has a scale.
function roundAxis(max) {
  if (!(max > 0)) return { top: 4, ticks: [0, 1, 2, 3, 4] };
  // Up to five steps, each a round whole number: 2.5 only from 25 up, so a count of workouts never
  // reads 0, 2.5, 5, 7.5, 10 (Duet loop 5, round 1).
  const rough = max / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const multipliers = power >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  const step = multipliers.map((m) => m * power).find((s) => s >= rough);
  const wholeStep = Math.max(1, step);
  const top = Math.ceil(max / wholeStep) * wholeStep;
  const ticks = [];
  for (let t = 0; t <= top + 1e-9; t += wholeStep) ticks.push(Math.round(t * 100) / 100);
  return { top, ticks };
}
