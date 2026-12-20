package com.worktrac.backend.devlogin;

import java.util.List;

/** One seeded login on the local dev sign-in page, described well enough to pick the right one. */
public record DevLoginAccount(String email, boolean admin, List<Household> households) {

    public record Household(Long accountId, String name, String plan, String role, String personName) {
    }
}
