package com.worktrac.backend.workoutsession;

import java.util.List;

// One exercise's sets in one routine of a workout: `sets` are positions in that exercise's
// HistoryEntryDto.sets. See HistorySessionDto.parts.
public record HistoryPartDto(Long exerciseId, String routineName, List<Integer> sets) {
}
