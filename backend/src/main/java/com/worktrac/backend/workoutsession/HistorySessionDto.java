package com.worktrac.backend.workoutsession;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.util.List;

// routineName (phase 1d, V135) is the routine the workout was done from, for History's routine line;
// null for a workout done without one. A column on the session row, so History's fingerprint already
// covers it (the session's row_version moves when it is stamped).
//
// parts is sent only when an exercise was done in more than one of the workout's routines, which
// HistoryEntryDto.routineName can't say: the workout's exercises split by routine, in the order each part was
// first logged. An entry still holds all of its exercise's sets, because records, volume and "Last
// time" read an exercise's workout whole; only the History card's groups read this.
//
// runs is each routine done in the workout, by id and with its own sets (HistoryRunDto), for a routine's
// progress in Trends. Left out when there is none.
public record HistorySessionDto(Long id, Instant startedAt, Instant endedAt, boolean manual, String routineName,
                                 List<HistoryEntryDto> entries,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) List<HistoryPartDto> parts,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) List<HistoryRunDto> runs) {
}
