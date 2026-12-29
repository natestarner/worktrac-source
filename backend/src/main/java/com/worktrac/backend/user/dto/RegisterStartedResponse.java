package com.worktrac.backend.user.dto;

/** {@code signUpKey} goes back with the code on confirm-email: see SignUpKey. */
public record RegisterStartedResponse(String email, String signUpKey) {
}
