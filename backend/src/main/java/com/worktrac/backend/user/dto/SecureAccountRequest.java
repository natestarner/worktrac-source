package com.worktrac.backend.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record SecureAccountRequest(
        @NotNull Long changeId,
        @NotBlank @Size(max = 200) String token,
        @NotBlank @Size(min = 8, max = 200, message = "must be between 8 and 200 characters") String newPassword
) {
}
