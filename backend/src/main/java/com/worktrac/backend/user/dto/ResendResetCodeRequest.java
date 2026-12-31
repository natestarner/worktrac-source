package com.worktrac.backend.user.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

public record ResendResetCodeRequest(@NotBlank @Email(message = "must look like you@example.com") String email) {
}
