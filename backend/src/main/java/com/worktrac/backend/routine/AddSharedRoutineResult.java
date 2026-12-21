package com.worktrac.backend.routine;

/**
 * What Add answers: the person's copy, and whether they already had it ("Already in your routines",
 * Duet loop 2: a second Add opens the copy they have rather than making another; Copy to... still
 * makes another). For a routine the person shares themselves, the routine itself.
 */
public record AddSharedRoutineResult(RoutineDto routine, boolean alreadyHad) {
}
