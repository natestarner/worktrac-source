package com.worktrac.backend.admin;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * The Pages tab: anonymous daily page counts (V114). Approximate by nature -- a beacon can be
 * blocked, dropped or (within the rate limit) repeated -- and never tied to anybody.
 */
public record AdminPageViewsDto(
        List<Page> pages,
        List<Day> days,
        List<Referrer> referrers,
        Funnel funnel,
        FirstWorkouts firstWorkouts) {

    /** MARKETING or APP, and the page as counted ("/pricing", "/app/log/exercise"). */
    public record Page(String source, String page, long today, long last7Days, long last30Days) {
    }

    public record Day(LocalDate day, long marketing, long app) {
    }

    /** A site that linked to the marketing site, e.g. "google.com". */
    public record Referrer(String host, long views) {
    }

    /**
     * The last 30 days, step by step. Each step is counted on its own (page counts carry no identity),
     * so read them as proportions, not as the same people moving through.
     */
    public record Funnel(
            long marketingViews,
            long signUpPageViews,
            long signUpsStarted,
            long householdsCreated,
            long newHouseholdsThatLoggedAWorkout) {
    }

    /**
     * How new households get to a first workout, by the UTC month they signed up, newest first.
     *
     * @param excludedHouseholds Huddle's own households (an admin's, or a starner.co login's), left out
     *                           of every month so testing doesn't read as customers.
     */
    public record FirstWorkouts(List<FirstWorkoutMonth> months, long excludedHouseholds) {
    }

    /**
     * One sign-up month. {@code tooNew} households are still inside their first seven days and are in
     * none of the other counts, so {@code tooNew + within7Days + later + never == newHouseholds}, and
     * the share is always of households that have had their full seven days.
     */
    public record FirstWorkoutMonth(
            YearMonth month,
            long newHouseholds,
            long tooNew,
            long within7Days,
            long later,
            long never) {
    }
}
