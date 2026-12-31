package com.worktrac.backend.user.dto;

import com.worktrac.backend.identity.dto.Reconfirmation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Asks to change the email this login signs in with. The proof is the current password, or for a
 * login with none (Apple / Google), a fresh confirmation with a provider connected to it. Which one
 * is required is the server's call (EmailChangeService), so both are optional here.
 */
public record StartEmailChangeRequest(
        @NotBlank @Email(message = "must look like you@example.com") @Size(max = 255, message = "must be 255 characters or fewer") String newEmail,
        @Size(max = 200) String currentPassword,
        @Valid Reconfirmation reconfirmation
) {
}
