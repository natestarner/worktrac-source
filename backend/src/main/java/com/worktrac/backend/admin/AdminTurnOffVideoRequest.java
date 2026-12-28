package com.worktrac.backend.admin;

/** The YouTube video to turn off, as a link or its id. No actor field: see AdminController. */
public record AdminTurnOffVideoRequest(String video) {
}
