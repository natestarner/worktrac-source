// What useRoutines answers for these routines, all of them on the person's list. A routine living inside a
// program is on no list: name those in `everyRoutine`.
export function routinesAnswer({ routines, ...rest }) {
  return { routines, everyRoutine: routines, ...rest };
}
