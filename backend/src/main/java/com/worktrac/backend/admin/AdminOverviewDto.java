package com.worktrac.backend.admin;

import java.util.Map;

public record AdminOverviewDto(
        long totalAccounts,
        long totalUsers,
        long totalPeople,
        long totalSessions,
        long totalSets,
        long signupsLast7Days,
        long signupsLast30Days,
        long activeAccountsLast7Days,
        long activeAccountsLast30Days,
        long pendingRegistrations,
        // Logins that used Huddle (login_activity_days), today / 7 / 30 days, UTC.
        long activeLoginsToday,
        long activeLoginsLast7Days,
        long activeLoginsLast30Days,
        /** Distinct logins per platform in the last 30 days. A login on two platforms counts twice. */
        Map<String, Long> activeLoginsByPlatformLast30Days,
        /** Logins that belong to a household, and how many of them can sign in each way. */
        long loginsTotal,
        long passwordLogins,
        long appleLogins,
        long googleLogins,
        /** Logins with no password at all: they sign in only through Apple or Google. */
        long loginsWithoutPassword,
        /** Households by entitled plan (FREE / PLUS / PRO), as the Accounts tab derives it. */
        Map<String, Long> accountsByPlan,
        // Feature adoption: households that have used each at least once.
        long accountsWithRoutines,
        long accountsWithCustomExercises,
        long accountsWithCheckIns,
        long accountsWithMoreThanOneLogin,
        /** Households that have never logged a workout. */
        long accountsWithoutWorkouts,
        /** Subscriptions Stripe or a store still calls past due. Entitlement continues while they retry. */
        long pastDueAccounts,
        /** Still entitled, and set to end when the current period does. */
        long cancelingAccounts,
        /** Holding a paid plan because an admin granted it, not because anyone is being billed. */
        long compedAccounts) {
}
