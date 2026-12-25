// Whether a workout is running on the Apple Watch right now (components/watch/WatchSync.jsx says so). While
// one is, the Watch taps the wrist when rest is up, so this phone leaves its own alert out.
let running = false;
export const setWatchRunsWorkout = (on) => {
  running = on;
};
export const watchRunsWorkout = () => running;
