package com.worktrac.backend.explore;

import java.util.List;

/**
 * The admin portal's Explore page: which login is the Huddle login here ({@code loginEmail}, null
 * when none is set and Explore is hidden), and that login's routines with their switch.
 */
public record AdminExploreDto(String loginEmail, List<Row> routines) {

    public record Row(Long id, String name, int exerciseCount, boolean shown, boolean shared) {
    }
}
