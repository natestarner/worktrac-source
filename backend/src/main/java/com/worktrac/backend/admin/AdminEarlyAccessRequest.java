package com.worktrac.backend.admin;

/** Switches one early-access feature on or off for a household. No actor field: see AdminController. */
public record AdminEarlyAccessRequest(boolean enabled) {
}
