package com.worktrac.backend.exercise;

// A YouTube link somebody pasted: to look up (POST /api/exercises/video-lookup), or to put on one of the household's
// own exercises (PUT /api/exercises/{id}/video), where null takes the video off. Only the link: who made the video and
// its shape are asked of YouTube again on a save, never taken from the client.
public record ExerciseVideoRequest(String link) {
}
