package com.worktrac.backend.exercise;

// An exercise's how-to video, as the client needs it: which provider, the video's id there, where the
// demonstration starts, and who made it. Never a URL -- the client builds the one URL it uses (its own
// /embed/youtube.html page), so nothing in a row can point the player elsewhere.
//
// Only one that can be played is sent (ExerciseVideo). An exercise with no video, or whose video the checker
// found unavailable or Huddle turned off, carries null; a client from before videos ignores the field.
//
// tall: taller than it is wide, a YouTube Short (V228). shared: it came with a routine or a program somebody
// shared, so it can be reported (V229). Both are missing from a catalog cached before them, which reads as false.
public record ExerciseVideoDto(
        String provider,
        String videoId,
        Integer startSeconds,
        String sourceLabel,
        boolean tall,
        boolean shared
) {
}
