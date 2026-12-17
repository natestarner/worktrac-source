package com.worktrac.backend.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** The "This wasn't me" link's two halves: /secure-account?c={changeId}&t={token}. */
public record SecureAccountPreviewRequest(
        @NotNull Long changeId,
        @NotBlank @Size(max = 200) String token
) {
}
