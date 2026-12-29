// A simulated iPhone and Apple Watch for the tests in this folder (scripts/watch-sim.sh).
//
// The Watch and the iPhone's native queue are the real Swift rules, compiled for this machine and asked one
// question at a time (ios/App/WatchSim/main.swift). The page is the real providers and WatchSync, under fake
// timers. What is simulated is only what lies between them: messages that take a while, arrive twice or out of
// order, a Watch out of reach, and a page that iOS freezes while the iPhone is locked.
import { execFileSync } from 'node:child_process';

export const SIM = process.env.WATCH_SIM;
export const LOGIN = '1:2';
export const PERSON = 7;

export const T0 = 1_798_113_600_000;

export const EXERCISES = [
  { id: 1, name: 'Bench Press', trackingType: 'strength', loadType: 'weighted', primaryMuscles: ['chest'] },
  { id: 2, name: 'Barbell Row', trackingType: 'strength', loadType: 'weighted', primaryMuscles: ['lats'] },
  { id: 3, name: 'Biceps Curl', trackingType: 'strength', loadType: 'weighted', primaryMuscles: ['biceps'] },
  { id: 4, name: 'Plank', trackingType: 'duration', loadType: 'bodyweight', primaryMuscles: ['abs'] },
  { id: 5, name: 'Push-up', trackingType: 'strength', loadType: 'bodyweight', primaryMuscles: ['chest'] },
  { id: 6, name: 'Lat Pulldown', trackingType: 'strength', loadType: 'weighted', primaryMuscles: ['lats'] },
  { id: 7, name: 'Jumping Jacks', trackingType: 'strength', loadType: 'bodyweight', primaryMuscles: ['quads'] },
  { id: 8, name: 'Run', trackingType: 'strength', loadType: 'bodyweight', primaryMuscles: ['quads'] },
];

export const SELF_PACED = {
  id: 31, name: 'Push day', routineType: 'self_paced', exercises: [
    { id: 101, exerciseId: 1, exerciseName: 'Bench Press', targetSetCount: 2, targetReps: 8, targetWeight: 100, targetUnit: 'lb' },
    { id: 102, exerciseId: 2, exerciseName: 'Barbell Row' },
    { id: 103, exerciseId: 3, exerciseName: 'Biceps Curl', targetSetCount: 3, targetReps: 10 },
    { id: 104, exerciseId: 4, exerciseName: 'Plank' },
  ],
};

export const TIMED = {
  id: 32, name: 'Circuit', routineType: 'timed', rounds: 2, roundRestUntilReady: true, exercises: [
    { id: 201, exerciseId: 7, exerciseName: 'Jumping Jacks', stepMode: 'countdown', durationSeconds: 20, section: 'warmup' },
    { id: 202, exerciseId: 5, exerciseName: 'Push-up', stepMode: 'until_done', targetReps: 15, restAfterSeconds: 20 },
    { id: 203, exerciseId: 4, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 15 },
    { id: 204, exerciseId: 8, exerciseName: 'Run', stepMode: 'countdown', durationSeconds: 40 },
  ],
};

// Every step on the clock, as an interval workout is: nothing in it waits for a tap.
export const INTERVALS = {
  id: 33, name: 'Intervals', routineType: 'timed', exercises: [
    { id: 301, exerciseId: 7, exerciseName: 'Jumping Jacks', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 10 },
    { id: 302, exerciseId: 8, exerciseName: 'Run', stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 10 },
    { id: 303, exerciseId: 4, exerciseName: 'Plank', stepMode: 'countdown', durationSeconds: 30 },
  ],
};

export const ROUTINES = [SELF_PACED, TIMED, INTERVALS];
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)], chance: (p) => next() < p };
}

/** The Swift half: the Watch's workout and the iPhone's queue, as JSON between questions. */
export class Swift {
  watch = null;
  queue = null;

  ask(ops) {
    const input = JSON.stringify({ watch: this.watch, queue: this.queue, ops });
    const answer = JSON.parse(execFileSync(SIM, { input, maxBuffer: 64 * 1024 * 1024 }).toString());
    this.watch = answer.watch;
    this.queue = answer.queue;
    return answer.out;
  }

  one(op) {
    return this.ask([op])[0];
  }
}
