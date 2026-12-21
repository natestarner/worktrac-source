package com.worktrac.backend.routine;

import jakarta.validation.constraints.NotNull;

/** Add: the person whose own copy it becomes (any person this login can log for). */
public record AddSharedRoutineRequest(@NotNull Long personId) {
}
