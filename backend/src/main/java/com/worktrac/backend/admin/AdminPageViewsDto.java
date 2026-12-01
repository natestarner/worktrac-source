package com.worktrac.backend.admin;

import java.time.LocalDate;
import java.util.List;

/**
 * The Pages tab: anonymous daily page counts (V114). Approximate by nature -- a beacon can be
 * blocked, dropped or (within the rate limit) repeated -- and never tied to anybody.
 */
public record AdminPageViewsDto(
        List<Page> pages,
        List<Day> days,
        List<Referrer> referrers,
        Funnel funnel) {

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
}
