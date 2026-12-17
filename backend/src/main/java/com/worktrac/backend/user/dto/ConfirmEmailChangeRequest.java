package com.worktrac.backend.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record ConfirmEmailChangeRequest(
        @NotBlank @Pattern(regexp = "\\d{6}", message = "must be the 6-digit code") String code
) {
}
