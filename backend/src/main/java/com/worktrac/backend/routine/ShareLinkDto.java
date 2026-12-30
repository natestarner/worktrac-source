package com.worktrac.backend.routine;

/**
 * Share's answer: the code and the link to hand out, built from this environment's web address, and whether it
 * shows the plan's sets and reps. One from before V226 doesn't.
 */
public record ShareLinkDto(String code, String url, boolean targets) {
}
