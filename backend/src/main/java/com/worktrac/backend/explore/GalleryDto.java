package com.worktrac.backend.explore;

import com.worktrac.backend.program.SharedProgramDto;
import com.worktrac.backend.routine.SharedRoutineDto;
import java.util.List;

/**
 * Explore (GET /api/gallery): the featured creator and their programs and routines that are switched on, in
 * order. With neither the app shows no Explore section at all; {@code creator} is then null too. An app from
 * before programs reads only {@code routines}.
 */
public record GalleryDto(SharedRoutineDto.Creator creator, List<SharedRoutineDto> routines,
                         List<SharedProgramDto> programs) {

    public static final GalleryDto EMPTY = new GalleryDto(null, List.of(), List.of());
}
