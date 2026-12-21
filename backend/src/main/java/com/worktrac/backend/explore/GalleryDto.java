package com.worktrac.backend.explore;

import com.worktrac.backend.routine.SharedRoutineDto;
import java.util.List;

/**
 * Explore (GET /api/gallery): the featured creator and their routines that are switched on, in order.
 * No routines means the app shows no Explore section at all; {@code creator} is then null too.
 */
public record GalleryDto(SharedRoutineDto.Creator creator, List<SharedRoutineDto> routines) {

    public static final GalleryDto EMPTY = new GalleryDto(null, List.of());
}
