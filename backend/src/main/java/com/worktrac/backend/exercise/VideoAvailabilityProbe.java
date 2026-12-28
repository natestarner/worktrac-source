package com.worktrac.backend.exercise;

/**
 * Asks the video's host whether a video can be embedded. An interface so tests can answer
 * without the network; the real one is {@link YouTubeOembedProbe}.
 */
public interface VideoAvailabilityProbe {

    enum Availability {
        /** The host answered: the video exists, is public or unlisted, and may be embedded. */
        AVAILABLE,
        /** The host answered: removed, private, or embedding turned off. */
        UNAVAILABLE,
        /** No definite answer (timeout, 5xx, rate limit). Changes nothing. */
        UNKNOWN
    }

    /** What the host says about one video. {@code channel} is null unless it is AVAILABLE. */
    record Details(Availability availability, String channel, boolean tall) {
    }

    Availability check(String videoId);

    /** {@link #check}, with who made it and its shape, for somebody adding it to an exercise. */
    Details lookUp(String videoId);
}
