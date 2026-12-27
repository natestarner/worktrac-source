// A timed routine of several circuits, shared by the tests that play, list, share and review one:
//   Jacks · Superset ×2 (Squat, Row; 0:20 between them, 1:00 between rounds, 2:00 after)
//   · Core ×2, one at a time (Plank, Crunch; until ready between sets) · Run · Stretch
const step = (id, exerciseName, more) => ({ id, exerciseId: id, exerciseName, stepMode: 'countdown', durationSeconds: 40, section: 'main', ...more });

export const circuitRoutine = (patch) => ({
  id: 9,
  name: 'Full body',
  routineType: 'timed',
  rounds: 1,
  circuits: [
    { id: 101, name: 'Superset', rounds: 2, oneAtATime: false, roundRestSeconds: 60, restAfterSeconds: 120 },
    { id: 102, name: null, rounds: 2, oneAtATime: true, roundRestUntilReady: true },
    { id: 103, name: null, rounds: 1, oneAtATime: false },
  ],
  exercises: [
    step(1, 'Jacks', { section: 'warmup' }),
    step(2, 'Squat', { circuitId: 101, restAfterSeconds: 20 }),
    step(3, 'Row', { circuitId: 101, restAfterSeconds: 20 }),
    step(4, 'Plank', { circuitId: 102, restAfterSeconds: 30 }),
    step(5, 'Crunch', { circuitId: 102 }),
    step(6, 'Run', { circuitId: 103 }),
    step(7, 'Stretch', { section: 'cooldown' }),
  ],
  ...patch,
});

// The same as people go around it by hand: a superset, an exercise on its own, and a circuit of three.
export const selfPacedCircuits = (patch) => ({
  id: 10,
  name: 'Upper',
  routineType: 'standard',
  circuits: [
    { id: 201, rounds: 3 },
    { id: 202, rounds: 1 },
    { id: 203, rounds: 2 },
  ],
  exercises: [
    { id: 11, exerciseId: 1, exerciseName: 'Bench', circuitId: 201 },
    { id: 12, exerciseId: 2, exerciseName: 'Row', circuitId: 201 },
    { id: 13, exerciseId: 3, exerciseName: 'Squat', circuitId: 202 },
    { id: 14, exerciseId: 4, exerciseName: 'Curl', circuitId: 203 },
    { id: 15, exerciseId: 5, exerciseName: 'Dip', circuitId: 203 },
    { id: 16, exerciseId: 6, exerciseName: 'Plank', circuitId: 203 },
  ],
  ...patch,
});
