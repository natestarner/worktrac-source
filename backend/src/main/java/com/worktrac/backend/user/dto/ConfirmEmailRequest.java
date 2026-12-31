package com.worktrac.backend.user.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record ConfirmEmailRequest(
        @NotBlank @Email(message = "must look like you@example.com") String email,

        @NotBlank @Pattern(regexp = "\\d{6}", message = "must be a 6-digit code") String code,

        // Null from app builds older than 2.5, which are confirmed on the code alone.
        @Size(max = 100) String signUpKey,

        // The color picked on the sign-up page, as PersonColor's key. Null from older builds, and one this
        // version doesn't know is ignored: a color never stands in the way of a new account.
        @Size(max = 20) String color
) {
}
