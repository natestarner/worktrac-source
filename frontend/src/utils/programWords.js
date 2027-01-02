// What a program's screens say, from programPlan.js's answers. Pure, so the Log card, the Routines tab and the
// program's page say it alike.

import { formatDateLabel, formatTime, localeFormat, toLocalDateStr } from './datetime';
import { namesText } from './groupRun';
import { MAIN, sectionOf } from './timedSteps';
import { DONE, SKIPPED, WEEKDAYS, finishDay, nextDay, planOf, trainingDayCount, weekdayOf, weeksIn, weeksNeeded } from './programPlan';

const DAY_MS = 24 * 60 * 60 * 1000;
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export function count(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

// "5 of 30 done".
export function doneText(plan) {
  if (plan.finished && plan.total === 0) return 'All skipped'; // not "0 of 0 done"
  return `${plan.done} of ${plan.total} done`;
}

// Said once it has started. Who is named only when it is anybody else: on their own page "started" says it.
export function startedText(program, personIds, activePersonId, people) {
  const names = (people ?? []).filter((p) => personIds.includes(p.id)).map((p) => p.name);
  const alone = personIds.length === 1 && personIds[0] === activePersonId;
  return `${program.name} started${alone ? '' : ` for ${namesText(names)}`}`;
}

// Under a listed routine the program they are doing has a copy of (Nate, 2027-01-01): the two look the same. `starts`:
// Start here is the program's, when that is its next workout (programEntries.js#programsVersionOf).
export function alsoInText(program, routines, routine, starts) {
  const copies = program ? routines.filter((r) => r.programId === program.id && r.listedRoutineId === routine.id) : [];
  const plan = copies.length > 0 && planOf(program);
  if (!plan || plan.finished) return null;
  const next = copies.find((r) => r.id === plan.next?.workout.routineId);
  return next && starts(next) ? `Next in ${program.name}. Starts this week’s version.` : `Also in ${program.name}`;
}

// Where they are in it, in a few words. `doing`: it is the one they are doing now.
export function placeText(program, plan, doing) {
  if (!program.mine) return 'Not started';
  if (plan.finished) return 'Finished';
  return doing ? `Next: ${plan.next?.workout.name}` : `Stopped at week ${plan.current?.number}`;
}

// "6 weeks · 30 workouts", for a program nobody here has started.
export function lengthText(program) {
  return `${count(weeksIn(program) * program.timesAround, 'week')} · ${count(program.workouts.length * program.timesAround, 'workout')}`;
}

// "week 3", "weeks 3 and 4", "weeks 3 to 6", while one is being made.
export function weeksFromTo(from, to) {
  if (from === to) return `week ${from}`;
  return `weeks ${from} ${to === from + 1 ? 'and' : 'to'} ${to}`;
}

// The workout by its name; one already done by what was done, which can have been another routine that day, or
// before the program was changed.
export function slotName(slot) {
  return (slot.state === DONE && slot.entry.routineName) || slot.workout.name;
}

// "Week 4 · Easy week", or "Week 4" for one with no name.
export function weekTitle(week) {
  return [`Week ${week.number}`, week.name].filter(Boolean).join(' · ');
}

export function slotText(slot) {
  return `Week ${slot.weekNumber}, workout ${slot.place}`;
}

// "Today", "Tomorrow", "Monday", or the date from a week away.
export function dayAhead(day, now = new Date()) {
  const days = Math.round((new Date(day).setHours(12) - new Date(now).setHours(12, 0, 0, 0)) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return days < 7 ? weekdayOf(day).name : localeFormat(day, { month: 'long', day: 'numeric' });
}

// "Today", "Yesterday", "Sunday", or "Dec 3".
export function dayDone(iso, now = new Date()) {
  const label = formatDateLabel(toLocalDateStr(iso));
  const days = (new Date(now).setHours(12) - new Date(iso).setHours(12)) / DAY_MS;
  return label === 'Today' || label === 'Yesterday' || days >= 6.5 ? label : weekdayOf(new Date(iso)).name;
}

// About when it ends, "March 5", or null without training days.
export function finishText(program, plan, now = new Date()) {
  const first = nextDay(program, now);
  const day = first && finishDay(program.mine.trainingDays, plan.left, first);
  return day && monthDay(day, now);
}

// "March 5", with its year only when that could be taken for another one.
export function monthDay(day, now = new Date()) {
  const soon = day - now < 300 * DAY_MS;
  return localeFormat(day, { month: 'long', day: 'numeric', ...(soon ? {} : { year: 'numeric' }) });
}

// What picking these days means, for a program with `left` workouts still to do and `perWeek` in its own week.
export function daysMeaning(days, left, perWeek, first) {
  const chosen = trainingDayCount(days);
  if (!chosen) return null;
  const weeks = weeksNeeded(left, chosen);
  const own = weeksNeeded(left, perWeek);
  const about = `About ${count(weeks, 'week')}.`;
  return {
    lead: `${count(left, 'workout')}, done around ${monthDay(finishDay(days, left, first), first)}`,
    rest: chosen === perWeek || weeks === own ? about : `${about} At ${NUMBERS[perWeek]?.toLowerCase() ?? perWeek} days a week, ${own}.`,
  };
}

// "Mon, Wed, Fri", "Every day", or null.
export function trainingDaysText(days) {
  if (!days) return null;
  if (trainingDayCount(days) === 7) return 'Every day';
  return WEEKDAYS.filter((d) => days & d.bit).map((d) => d.short).join(', ');
}

// The same with this device's reminder: "Mon, Wed, Fri · Reminder at 7:00 AM".
export function trainingDaysHint(days, remindedAt) {
  if (!days) return 'Not set';
  return `${trainingDaysText(days)}${remindedAt ? ` · Reminder at ${formatTime(new Date(`2000-01-01T${remindedAt}`))}` : ''}`;
}

// The line under a workout that is done or skipped: "Monday", "Sunday, done early", "Skipped". `moved`: when it is
// now, for one moved to another day in History (programResult.js#movedTo).
export function slotStateText(slot, week, now, moved = null) {
  if (slot.state === SKIPPED) return 'Skipped';
  const early = week.slots.some((s) => s.place < slot.place && s.state !== SKIPPED && (!s.state || Date.parse(s.entry.happenedAt) > Date.parse(slot.entry.happenedAt)));
  if (moved) return dayDone(moved, now);
  return `${dayDone(slot.entry.happenedAt, now)}${early ? ', done early' : ''}`;
}

// The line under another week: "5 of 5 done", "Week 1 again".
export function weekText(week) {
  if (week.done > 0) return `${week.done} of ${week.slots.length - week.skipped} done`;
  if (week.skipped === week.slots.length) return 'Skipped';
  const size = count(week.slots.length, 'workout');
  return week.lap > 1 ? `Week ${week.week} again` : size;
}

// The same with the week's name before it, where only its number is said beside it.
export function weekLine(week) {
  return [week.name, weekText(week)].filter(Boolean).join(' · ');
}

export const isWeekDone = (week) => week.slots.every((s) => s.state) && week.slots.some((s) => s.state === DONE);

export function awayText(weeks) {
  return `It’s been ${NUMBERS[weeks]?.toLowerCase() ?? weeks} weeks.`;
}

// Who else a change to a program is for: everybody's names, or none while it is one person's.
export function sharedNames(program, people) {
  const names = program?.family ? (people ?? []).filter((p) => program.people.includes(p.id)).map((p) => p.name) : [];
  return names.length > 1 ? names : [];
}

// "From Huddle", "Managed by Nate", or null, as routineCard.js#routineWho says it for a routine.
export function programWho(program) {
  if (program.sourceName) return `From ${program.sourceName}`;
  return program.family && !program.managedByYou && program.managedByName ? `Managed by ${program.managedByName}` : null;
}

// The exercise a workout is pictured by: its first after the warm-up.
export function pictureStep(routine) {
  const steps = routine?.exercises ?? [];
  return steps.find((s) => sectionOf(s) === MAIN) ?? steps[0] ?? null;
}
