package com.worktrac.backend.admin;

/** Switches a household's sharing off or back on. No actor field: see AdminController. */
public record AdminSharingRequest(boolean off) {
}
