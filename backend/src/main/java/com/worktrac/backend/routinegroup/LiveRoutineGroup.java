package com.worktrac.backend.routinegroup;

import java.time.Instant;

/** A family run going now in the household, for the Routines list's Join. */
public record LiveRoutineGroup(String groupKey, Long routineId, String routineName, String starterName,
                               Instant startedAt, boolean startedByYou) {
}
