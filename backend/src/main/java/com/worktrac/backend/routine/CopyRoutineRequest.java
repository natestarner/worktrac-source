package com.worktrac.backend.routine;

import jakarta.validation.constraints.NotEmpty;

import java.util.List;
import jakarta.validation.constraints.Size;

public record CopyRoutineRequest(
        @NotEmpty @Size(max = 20, message = "cannot copy to more than 20 people at once")
        List<Long> targetPersonIds,
        // Tell each person it lands on (Pro). Absent from an app version that predates it, which means no:
        // that version never showed the trainer the choice.
        Boolean letThemKnow) {
}
