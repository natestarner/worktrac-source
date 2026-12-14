package com.worktrac.backend.workoutsession;

import java.time.Instant;

// Either field may be sent alone, and every build before end-time editing sends only startedAt.
// startedAt MOVES the whole workout (its end and length move with it); endedAt changes only the end.
// Both are absolute values, so replaying the same request changes nothing the second time.
public record EditSessionRequest(Instant startedAt, Instant endedAt) {
}
