package com.worktrac.backend.explore;

import java.util.List;

/**
 * The admin portal's Explore page: which login is the Huddle login here ({@code loginEmail}, null
 * when none is set and Explore is hidden), and that login's routines and programs, each with its switch.
 */
public record AdminExploreDto(String loginEmail, List<Row> routines, List<ProgramRow> programs) {

    public record Row(Long id, String name, int exerciseCount, boolean shown, boolean shared) {
    }

    /** @param weeks as many as it takes to do it all, each time around counted */
    public record ProgramRow(Long id, String name, int weeks, int workouts, boolean shown, boolean shared) {
    }
}
