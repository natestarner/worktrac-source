package com.worktrac.backend.routinegroup;

import java.time.Instant;
import java.util.List;

/**
 * A family run going now in the household, for the Routines list's Join.
 *
 * @param leftPersonIds who was following it and left: it isn't offered to them again
 */
public record LiveRoutineGroup(String groupKey, Long routineId, String routineName, String starterName,
                               Instant startedAt, boolean startedByYou, List<Long> leftPersonIds) {
}
