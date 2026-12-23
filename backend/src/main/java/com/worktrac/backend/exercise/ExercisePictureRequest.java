package com.worktrac.backend.exercise;

// PUT /api/exercises/{id}/picture -- the picture of one of the household's own exercises: a key the
// library or the icon set has (ExercisePictures), or null for none.
public record ExercisePictureRequest(String imageKey) {
}
