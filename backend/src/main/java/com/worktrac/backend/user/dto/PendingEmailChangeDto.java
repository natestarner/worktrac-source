package com.worktrac.backend.user.dto;

import java.time.Instant;

/** A change waiting for its code: where the code went, when it stops working, and when to resend. */
public record PendingEmailChangeDto(String newEmail, Instant codeExpiresAt, Instant resendAvailableAt) {
}
