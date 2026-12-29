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
//
// `groupKey` is shared by the runs of everyone who started the routine together (V141), and left out for a
// run started alone. The Family page matches it across the people a device holds; it says nothing about
// anyone whose History that login can't already read.
public record HistoryRunDto(Long routineId, String routineName, @JsonInclude(JsonInclude.Include.NON_NULL) Long seconds,
                            @JsonInclude(JsonInclude.Include.NON_NULL) List<Part> parts,
                            @JsonInclude(JsonInclude.Include.NON_NULL) String groupKey) {

    public record Part(Long exerciseId, List<Integer> sets) {
    }
}
