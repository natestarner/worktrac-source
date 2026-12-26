// A made-up person's training, the same every time for one seed, holding what real ones do and random
// ones rarely would: kilos beside pounds, quarter kilos, body weight then weight, failed lifts, numbers
// left out by a timed routine, an assisted machine, holds, runs in miles and kilometers, two workouts at once, workouts either
// side of midnight, a clock change and New Year.
const ZONES = ['America/New_York', 'Pacific/Auckland', 'UTC', 'Asia/Kolkata', 'America/Los_Angeles', 'Europe/London'];
// Its last day: just into a year, a Monday, a Sunday, and the days clocks change.
const ENDS = ['2027-01-01T04:59:00Z', '2027-01-04T00:30:00Z', '2026-11-01T06:30:00Z', '2026-03-08T07:30:00Z', '2026-12-27T23:30:00Z', '2028-02-29T12:00:00Z'];

const DAY = 86_400_000;

export function randomOf(seed) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const upTo = (n) => Math.floor(next() * n);
  return { chance: (p) => next() < p, upTo, pick: (list) => list[upTo(list.length)] };
}

const set = (more) => ({ weight: 0, reps: 0, durationSeconds: null, unit: 'lb', distance: null, distanceUnit: null, ...more });

function lift({ chance, upTo, pick }, unit) {
  // Few different numbers, so ties are common.
  const weight = unit === 'kg' ? pick([20, 41.25, 42.5, 43.75, 45, 61.24, 100]) : pick([95, 100, 100.5, 135, 187.5, 225]);
  return set({ unit, weight, reps: chance(0.06) ? 0 : pick([1, 2, 5, 7, 8, 10, 12, 13, 20 + upTo(3)]) });
}

const EXERCISES = [
  { id: 1, name: 'Bench Press', make: lift },
  { id: 2, name: 'Squat', make: (r, unit) => lift(r, r.chance(0.3) ? (unit === 'kg' ? 'lb' : 'kg') : unit) },
  { id: 3, name: 'Push-up', make: ({ pick }, unit) => set({ unit, reps: pick([0, 8, 12, 15, 30]) }) },
  { id: 4, name: 'Pull-up', make: ({ chance, pick }, unit) => set({ unit, reps: pick([1, 5, 8, 10]), weight: chance(0.3) ? pick([2.5, 10, 25]) : 0 }) },
  { id: 5, name: 'Plank', make: ({ chance, pick }, unit) => set({ unit, durationSeconds: pick([1, 30, 45, 60, 90]), weight: chance(0.3) ? pick([10, 20]) : 0 }) },
  {
    id: 6, name: 'Run',
    make: ({ chance, pick }, unit) => set({
      unit, durationSeconds: pick([60, 480, 500, 1500, 1800]),
      ...(chance(0.8) ? pick([[0.25, 'mi'], [1, 'mi'], [3.11, 'mi'], [5, 'km'], [5.01, 'km'], [1, 'km']].map(([distance, distanceUnit]) => ({ distance, distanceUnit }))) : {}),
    }),
  },
  { id: 7, name: 'Row', make: ({ pick }, unit) => set({ unit, durationSeconds: pick([75, 110, 480]), distance: pick([400, 500, 2000]), distanceUnit: 'm' }) },
  {
    id: 8, name: 'Assisted Pull-up Machine',
    make: ({ chance, pick }, unit) => set({ unit, assisted: true, weight: chance(0.15) ? 0 : pick([2.5, 20, 40, 41.25, 60]), reps: pick([0, 1, 5, 8, 10, 12, 15]) }),
  },
];

// What a timed routine saves for a set nobody gave a number to, and the time it took.
function fromTimedRoutine({ chance, upTo }, made) {
  if (made.durationSeconds != null || !chance(0.1)) return made;
  const left = { ...made, elapsedSeconds: 20 + upTo(40) };
  if (chance(0.5)) return { ...left, weight: 0, weightNotRecorded: true };
  return chance(0.5) ? { ...left, reps: 0, repsNotRecorded: true } : left;
}

/** `history` newest first, as the app holds it. */
export function madeUpHistory(seed) {
  const random = randomOf(seed);
  const { chance, upTo, pick } = random;
  const zone = pick(ZONES);
  const now = Date.parse(pick(ENDS));
  const unit = pick(['lb', 'kg']);
  const history = [];
  let at = now - upTo(90) * 60_000;
  for (let id = 5 + upTo(90); id > 0; id -= 1) {
    const chosen = EXERCISES.filter(() => chance(0.4));
    const entries = (chosen.length ? chosen : [pick(EXERCISES)]).map(({ id: exerciseId, name: exerciseName, make }) => ({
      exerciseId, exerciseName, sets: Array.from({ length: 1 + upTo(4) }, () => fromTimedRoutine(random, make(random, unit))),
    }));
    history.push({ id, startedAt: new Date(at).toISOString(), entries });
    // Sometimes two at the same moment, sometimes months off.
    at -= chance(0.05) ? 0 : chance(0.05) ? (20 + upTo(80)) * DAY : upTo(5 * 24) * 3_600_000;
  }
  return { history, zone, now, unit };
}
