import { addMonths } from './dateRange';
import { fromLb, toLb } from './formulas';

// Body weight: { date, weight, unit } entries, one a day. No goal, no BMI, and no better or worse anywhere:
// Huddle doesn't know which way somebody wants it to go.

// Nobody weighs more: a slipped decimal point (1776 for 177.6), which would flatten the whole chart.
export const MOST_BODY_WEIGHT = { lb: 1500, kg: 700 };

// `list` (newest first) with `writes` done to it, in the order they were made. A write with no weight removes its day.
export function withWrites(list, writes) {
  if (writes.length === 0) return list;
  const byDate = new Map(list.map((entry) => [entry.date, entry]));
  for (const { date, weight, unit } of writes) {
    if (weight == null) byDate.delete(date);
    else byDate.set(date, { date, weight, unit });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

// In the household's unit now: as entered where that is the same, to a tenth where it isn't.
export function inUnit({ weight, unit }, wanted) {
  if (unit === wanted) return Number(weight);
  return Math.round(fromLb(toLb(Number(weight), unit), wanted) * 10) / 10;
}

const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2, useGrouping: false });
export const weightText = (weight) => format.format(weight);

// How far back the chart goes. Offered only where there is more to see.
const SPANS = [
  { value: '3', label: '3 months', months: 3 },
  { value: '12', label: '1 year', months: 12 },
  { value: 'all', label: 'All', months: null },
];

export function chartSpans(entries, today) {
  const oldest = entries[entries.length - 1]?.date;
  const inside = SPANS.findIndex(({ months }) => months == null || oldest >= addMonths(today, -months));
  return SPANS.slice(0, inside + 1);
}

export function within(entries, span, today) {
  const { months } = SPANS.find((s) => s.value === span) ?? SPANS[0];
  return months == null ? entries : entries.filter((entry) => entry.date >= addMonths(today, -months));
}

// What − and + move it by: a bathroom scale's own steps.
export const WEIGH_STEP = { lb: 0.2, kg: 0.1 };
