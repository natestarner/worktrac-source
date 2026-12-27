package com.worktrac.backend.stats;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Set;

/**
 * How many consecutive weeks a person has trained — the ONE definition of a streak in this app.
 *
 * <p>Extracted from {@code StatsService} when the trainer roster needed the same number. Two
 * implementations of "streak" would be two numbers a trainer and their client could compare and
 * find different, on the same screen in the same week, with no way to tell which was wrong.
 *
 * <p>⚠️ <b>The current week never breaks a streak just because it is still in progress.</b> That is
 * the whole subtlety and it is deliberate: counting from the current week would show every person a
 * streak of zero every Monday morning, which reads as "you lost it" rather than "the week has not
 * happened yet". So an empty current week is skipped rather than counted as a break, and the count
 * starts from last week instead.
 *
 * <p>⚠️ <b>Give it every week the person trained, never a chosen range.</b> Trends passed the range on
 * screen, so two years of training read "12 weeks" (Duet, 2026-12-25).
 *
 * <p>Weeks are identified by their START DATE in the caller's zone, so the caller owns the timezone
 * decision and this stays pure. The handbook states this rule as fact — see
 * {@code .claude/rules/user-facing-help.md}.
 */
public final class WeeklyStreak {

    private WeeklyStreak() {
    }

    /**
     * @param weeksTrained  week-start dates the person logged at least one workout in
     * @param currentWeekStart the start of the week we are in now, in the caller's zone
     */
    public static int consecutiveWeeks(Set<LocalDate> weeksTrained, LocalDate currentWeekStart) {
        LocalDate latest = latest(weeksTrained, currentWeekStart);
        return (int) ChronoUnit.WEEKS.between(weekBefore(weeksTrained, currentWeekStart), latest);
    }

    /**
     * The week that ended the streak: the most recent one with no workout, the current week aside. When
     * it falls before the first week the caller's data covers, the streak may be longer than counted.
     */
    public static LocalDate weekBefore(Set<LocalDate> weeksTrained, LocalDate currentWeekStart) {
        LocalDate cursor = latest(weeksTrained, currentWeekStart);
        while (weeksTrained.contains(cursor)) {
            cursor = cursor.minusWeeks(1);
        }
        return cursor;
    }

    private static LocalDate latest(Set<LocalDate> weeksTrained, LocalDate currentWeekStart) {
        return weeksTrained.contains(currentWeekStart) ? currentWeekStart : currentWeekStart.minusWeeks(1);
    }
}
