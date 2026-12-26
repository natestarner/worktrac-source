// Whether a workout is running on the Apple Watch right now (components/watch/WatchSync.jsx says so). While
// one is, the Watch taps the wrist when rest is up, so this phone leaves its own alert out.
//
// Held as the time it is true until (WatchQueue.swift#runsWorkoutUntil), because a Watch that dies or goes
// out of range never says it stopped, and then nobody would say that rest is up.
let until = 0;
export const setWatchRunsWorkoutUntil = (time) => {
  until = time ?? 0;
};
export const watchRunsWorkout = () => Date.now() < until;
