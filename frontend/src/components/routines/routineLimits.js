// The server's limit (RoutineRequest.java: @Size(max = 100)).
export const MAX_ROUTINE_EXERCISES = 100;

// `over`: how many have to come off before it can be saved; nothing over is the add screen refusing one more.
export function routineFullMessage(over = 0) {
  const limit = `A routine can have up to ${MAX_ROUTINE_EXERCISES} exercises.`;
  return over > 0 ? `${limit} Remove ${over} to save it.` : limit;
}
