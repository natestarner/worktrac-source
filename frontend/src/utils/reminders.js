import { trainingDaysAhead } from './programPlan';
import { slotText } from './programWords';

// What a training day's reminder says, and which are set. Pure.
//
// Each names the workout that is next NOW: a phone can't work it out while Huddle is closed, and nothing moves on
// until Huddle is open again, which sets them all afresh. So a workout done on another device is still named until
// then. They stop by themselves after two weeks without opening Huddle: that is somebody who has stopped.
const DAYS = 14;
// iOS keeps 64 for the whole app, and a timed routine may need 48 of them (MAX_STEP_ALERTS).
const MOST = 12;

/**
 * @param people [{ personId, name, time: 'HH:MM', program, plan }], in the order they are on screen; `name` null
 *               where there is only one person
 * @returns [{ personId, at: ms, title, body }], soonest first. People doing the same workout at the same time share one.
 */
export function remindersFor(people, now = new Date()) {
  const shared = new Map();
  for (const { personId, name, time, program, plan } of people) {
    const slot = plan?.next;
    if (!slot) continue;
    const [hour, minute] = time.split(':').map(Number);
    const title = `Today: ${slot.workout.name}`;
    const what = `${slotText(slot)} of ${program.name}.`;
    for (const day of trainingDaysAhead(program, now, DAYS)) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
      if (at <= now.getTime()) continue;
      const key = `${at}|${title}|${what}`;
      const held = shared.get(key) ?? { personId, at, title, what, names: [] };
      if (name) held.names.push(name);
      shared.set(key, held);
    }
  }
  return [...shared.values()]
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST)
    .map(({ what, names, ...reminder }) => ({ ...reminder, body: names.length ? `${listed(names)}: ${what}` : what }));
}

function listed(names) {
  return names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
