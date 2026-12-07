package com.worktrac.backend.admin;

// What the e2e test-data cleanup matches -- returned by the preview endpoint (what a delete WOULD
// remove) and by the delete endpoint (what this call DID remove), so the admin portal shows the same
// shape before and after confirming.
//
// A delete is bounded in time (TestDataCleanupService.MANUAL_BUDGET), so on a large backlog one call
// removes only part of it: remainingAccountCount says how many test households are still there, and
// complete says whether there is anything left at all. Both are additive fields; an older portal
// bundle reads the first three exactly as before.
public record AdminTestDataPreviewDto(
        long accountCount,
        long registrationEventCount,
        long pendingRegistrationCount,
        long loginCount,
        long remainingAccountCount,
        boolean complete) {
}
