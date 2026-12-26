package com.worktrac.backend.workoutsession;

import com.worktrac.backend.stats.SetSummaryDto;

import java.util.List;

// note is the session note (if any) left on this exercise for this session -- see
// com.worktrac.backend.sessionexercisenote -- so History can show what was written for a
// given past workout the same way the "Last time" card does.
//
// routineName is the routine this exercise was done as part of: the run its first set in a run
// belongs to. Null for an exercise logged outside any routine, or during one but not one
// of its exercises, which is how History tells the routine's exercises from the ones added to it.
// An exercise done in two routines is split by HistorySessionDto.parts.
public record HistoryEntryDto(Long exerciseId, String exerciseName, List<SetSummaryDto> sets, String note,
                              String routineName) {
}
