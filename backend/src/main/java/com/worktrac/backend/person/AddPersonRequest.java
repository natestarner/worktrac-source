package com.worktrac.backend.person;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** {@code color} is optional: without one (an older app) the server picks ({@link PersonColor#nextFor}). */
public record AddPersonRequest(
        @NotBlank @Size(max = 100, message = "must be 100 characters or fewer") String name, String color) {
}
