package com.worktrac.backend.workoutsession;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

// One time a routine was done in a workout, by the routine's ID: a name can change, and two routines can
// share one. `routineName` is its name that day, for a routine since deleted.
//
// `seconds` runs from its start to its last set, null when there is nothing to measure. Not to its end: that
// can be stamped later without a set changing, which the fingerprint would miss.
//
// `parts` is which sets were done in it, and is left out when they were all of the workout's, as they are
// in nearly every workout. `sets` are positions in that exercise's HistoryEntryDto.sets.
public record HistoryRunDto(Long routineId, String routineName, @JsonInclude(JsonInclude.Include.NON_NULL) Long seconds,
                            @JsonInclude(JsonInclude.Include.NON_NULL) List<Part> parts) {

    public record Part(Long exerciseId, List<Integer> sets) {
    }
}
