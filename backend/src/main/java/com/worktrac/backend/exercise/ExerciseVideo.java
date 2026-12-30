package com.worktrac.backend.exercise;

/**
 * An exercise's video as it is stored, whether or not it can be played now. {@code playable} is false for one the
 * checker found gone ({@link ExerciseVideoChecker}) and one Huddle has turned off (V230): nobody is shown it, and
 * whoever may change it is told so.
 */
public record ExerciseVideo(ExerciseVideoDto video, boolean playable) {

    static ExerciseVideoDto shown(ExerciseVideo stored) {
        return stored == null || !stored.playable() ? null : stored.video();
    }

    /** The same video from the same place. Its label and shape are YouTube's to say, not a choice. */
    boolean sameAs(ExerciseVideo other) {
        return other != null && video.videoId().equals(other.video.videoId())
                && java.util.Objects.equals(video.startSeconds(), other.video.startSeconds());
    }
}
