import { describe, expect, it } from 'vitest';
import shared from '../../../shared/record-rules/stats-from-history-cases.json';
import { counts, plainBadges, plainBoard, plainLine, plainOverview, plainPeriod, plainRecords, plainTrend } from '../test/plainMaths';
import { madeUpHistory } from '../test/madeUpHistory';
import { exerciseRecords, exerciseTrend, historyDigests, prBoard, trendsOverview } from './statsFromHistory';
import { buildHistoryPrFlags, historyPrFlagKey } from './historyPrFlags';
import { deriveExerciseSummaryFromHistory, effectiveBodyweightReps, effectiveDistanceBests, mergeBestWithLocalSets, mergeHeaviestWithLocalSets } from './exerciseSummaryFromHistory';
import { distanceMeasure, speedMeasure, weightLb } from './formulas';
import { setPrTypes } from './prDetection';
import { ALL_WEEKS, trendsPeriod } from './trendsPeriod';
import { bestAtEachRepCount, exerciseProgress } from './exerciseProgress';

// Every number on the PRs board and Trends against a second, plain calculation from the written rules
// (test/plainMaths.js). statsFromHistory.test.js proves the app and the server agree; this proves what
// they agree on is right.

const byId = (rows) => [...rows].sort((a, b) => a.exerciseId - b.exerciseId);
// The board, without the list of sets a workout's record is drawn with.
const boardNumbers = (rows) => byId(rows).map(({ measures, ...row }) => ({
  ...row,
  heaviest: oneSet(measures.heaviest),
  sessionVolume: wholeWorkout(measures.sessionVolume),
  bestSetVolume: oneSet(measures.bestSetVolume),
  totalReps: wholeWorkout(measures.totalReps),
  longestDistance: measures.longestDistance,
  bestPace: measures.bestPace,
}));
const oneSet = (m) => m && { value: m.value, weightLb: m.weightLb, reps: m.reps, sessionStartedAt: m.sessionStartedAt };
const wholeWorkout = (m) => m && { value: m.value, sessionStartedAt: m.sessionStartedAt, setCount: m.setCount };

const recordNumbers = (records) => (records.totalSets === 0 ? { totalSets: 0 } : records);
const overviewNumbers = ({ streakMayBeLonger: _a, hasAnyHistory: _b, ...numbers }) => numbers;

describe("the server's answers are the written rules'", () => {
  // Free: History stops at 90 days and the server's records don't, so a record can be older than anything here.
  describe.each(shared.cases.filter((c) => c.plan !== 'FREE').map((c) => [`${c.name} (${c.zone})`, c]))('%s', (_name, c) => {
    const { history, zone, now, expected } = c;

    it('the PRs board', () => expect(boardNumbers(expected.prs)).toEqual(byId(plainBoard(history))));

    it('Trends', () => {
      for (const [weeks, overview] of Object.entries(expected.overview)) {
        expect(overviewNumbers(overview), `${weeks} weeks`).toEqual(plainOverview(history, { weeks: Number(weeks), zone, now }));
      }
    });

    it('every exercise', () => {
      for (const [id, { records, trend }] of Object.entries(expected.exercises)) {
        expect(recordNumbers(records), `records of ${id}`).toEqual(plainRecords(history, Number(id), zone));
        for (const [weeks, points] of Object.entries(trend)) {
          expect(points, `${id} over ${weeks} weeks`).toEqual(plainTrend(history, Number(id), { weeks: Number(weeks), zone, now }));
        }
      }
    });
  });
});

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe("the app's answers are the written rules', over made-up years of training", () => {
  it.each(SEEDS)('history %i', (seed) => {
    const { history, zone, now } = madeUpHistory(seed);
    const digests = historyDigests({ months: byMonth(history) });
    const ids = new Set(history.flatMap((w) => w.entries.map((e) => e.exerciseId)));

    expect(boardNumbers(prBoard(digests))).toEqual(byId(plainBoard(history)));
    for (const weeks of [4, 12, 26]) {
      expect(overviewNumbers(trendsOverview(digests, { weeks, zone, now })), `${weeks} weeks`).toEqual(plainOverview(history, { weeks, zone, now }));
    }
    const { setMarks, sessionMarks } = buildHistoryPrFlags(history);
    for (const id of ids) {
      expect(recordNumbers(exerciseRecords(digests, id, { zone })), `records of ${id}`).toEqual(plainRecords(history, id, zone));
      for (const weeks of [4, 26, 260]) {
        expect(exerciseTrend(digests, id, { weeks, zone, now }), `${id} over ${weeks} weeks`).toEqual(plainTrend(history, id, { weeks, zone, now }));
      }
      for (const badge of plainBadges(history, id)) {
        const key = historyPrFlagKey(badge.workoutId, id);
        expect(setMarks.get(key), `badges of ${id} in ${badge.workoutId}`).toEqual(badge.sets);
        expect(sessionMarks.has(key), `volume badge of ${id} in ${badge.workoutId}`).toBe(badge.volume);
      }
    }
  });
});

// Trends' volume is exact until it is read; the plain one is already to a tenth.
const toTenth = ({ totalVolumeLb, ...sum }) => ({ ...sum, totalVolumeLb: Math.round(totalVolumeLb * 10) / 10 });

describe("Trends' top card and an exercise's page", () => {
  it.each(SEEDS)('history %i', (seed) => {
    const { history, zone, now } = madeUpHistory(seed);
    const digests = historyDigests({ months: byMonth(history) });
    for (const weeks of [4, 12, ALL_WEEKS]) {
      const period = trendsPeriod(digests, { weeks, zone, now });
      const plain = plainPeriod(history, { weeks: weeks === ALL_WEEKS ? null : weeks, zone, now });
      expect(toTenth(period.totals), `${weeks} weeks`).toEqual(plain.totals);
      expect(period.before && toTenth(period.before), `before ${weeks} weeks`).toEqual(plain.before);
      for (const { from, to, ...bar } of period.bars) expect(toTenth(bar), from).toEqual(plain.between(from, to));
    }
    for (const { exerciseId: id, bestPace } of plainBoard(history)) {
      const { points, kind } = exerciseProgress(digests, id, { weeks: ALL_WEEKS, zone, now });
      const line = plainLine(history, id);
      expect(points.map((p) => [p.sessionId, p.loadedEst1rmLb]), `line of ${id}`).toEqual(line.map((p) => [p.sessionId, p.loadedEst1rmLb]));
      if (kind === 'distance') {
        const best = line.map((_, i) => line.slice(0, i).filter((p) => p.farthest != null));
        expect(points.map((p) => p.isPr), `farthest of ${id}`).toEqual(
          line.map((p, i) => p.farthest != null && best[i].length > 0 && best[i].every((b) => p.farthest > b.farthest)),
        );
        if (bestPace) expect(points.map((p) => p.pace != null), `pace of ${id}`).toEqual(line.map((p) => p.paced));
      }
      const sets = history.flatMap((w) => w.entries.filter((e) => e.exerciseId === id).flatMap((e) => e.sets)).filter(counts);
      for (const { reps, weightLb: heaviest } of bestAtEachRepCount(digests, id) ?? []) {
        expect(heaviest, `${reps} reps of ${id}`).toBeCloseTo(Math.max(...sets.filter((s) => s.reps >= reps).map(weightLb)), 4);
      }
    }
  });
});

// "New PR!" is decided as Log set is tapped, from the bests before it; the badge is worked out later from History.
describe('the celebration says what the badge will, set by set', () => {
  it.each(SEEDS)('history %i', (seed) => {
    const [live, ...past] = madeUpHistory(seed).history;
    // Entered for the same moment as another, which of the two is under way can't be told.
    if (past[0]?.startedAt === live.startedAt) return;
    for (const { exerciseId, sets } of live.entries) {
      const { best, bodyweightReps, heaviestWeightLb, ...distances } = deriveExerciseSummaryFromHistory(past, exerciseId, null, live.startedAt);
      const badges = plainBadges([live, ...past], exerciseId).at(-1).sets;
      sets.forEach((set, i) => {
        const before = sets.slice(0, i);
        const held = mergeBestWithLocalSets(best, before, live.startedAt);
        const { longestDistance, bestPace } = effectiveDistanceBests(distances, distances, before, live.startedAt);
        expect(setPrTypes(set, {
          best: held,
          bodyweightReps: effectiveBodyweightReps(null, { bodyweightReps }, before),
          heaviestLb: mergeHeaviestWithLocalSets(heaviestWeightLb, before),
          distance: distanceMeasure(longestDistance),
          speed: speedMeasure(bestPace),
        }), `set ${i + 1} of ${exerciseId}`).toEqual(badges[i]);
      });
    }
  });
});

function byMonth(history) {
  const months = {};
  for (const w of history) (months[w.startedAt.slice(0, 7)] ??= { sessions: [] }).sessions.push(w);
  return months;
}
