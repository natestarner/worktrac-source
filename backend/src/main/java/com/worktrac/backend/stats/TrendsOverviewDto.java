package com.worktrac.backend.stats;

import java.math.BigDecimal;
import java.util.List;

// hasAnyHistory answers "has this person EVER logged a set", independent of the requested range.
// The weekly points alone can't tell the difference between a brand-new person and one who simply
// hasn't trained in the last 4 weeks, and those need different empty states.
//
// workoutDays covers its own fixed trailing window rather than the requested range -- see
// StatsService#getOverview.
//
// currentStreakWeeks is the person's whole streak, never cut off at the range. streakMayBeLonger: it
// reaches the edge of a Free account's History window with older workouts behind it.
public record TrendsOverviewDto(
        List<WeeklyPointDto> weeks,
        int currentStreakWeeks,
        boolean streakMayBeLonger,
        int workoutsThisWeek,
        int workoutsLastWeek,
        BigDecimal volumeThisMonthLb,
        BigDecimal volumeLastMonthLb,
        List<WorkoutDayDto> workoutDays,
        boolean hasAnyHistory) {
}
