package com.worktrac.backend.workoutsession;

import java.time.Instant;
import java.util.List;

// routineName (phase 1d, V135) is the routine the workout was done from, for History's routine line;
// null for a workout done without one. A column on the session row, so History's fingerprint already
// covers it (the session's row_version moves when it is stamped).
public record HistorySessionDto(Long id, Instant startedAt, Instant endedAt, boolean manual, String routineName,
                                 List<HistoryEntryDto> entries) {
}
