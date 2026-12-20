package com.worktrac.backend.explore;

import jakarta.validation.constraints.Size;

/** The Huddle login's email; blank or null clears it, which hides Explore. */
public record AdminExploreLoginRequest(@Size(max = 255) String email) {
}
