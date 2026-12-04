package com.worktrac.backend.support;

import com.fasterxml.jackson.databind.JsonNode;

// Picks the exercise a test logs against BY NAME from the catalogue (GET /api/exercises).
//
// Tests used to take the catalogue's first row, which is alphabetical and so depends on what the
// library holds. When V128 (2026-12-04) added "90-90 Hold", a Time exercise, the first row stopped
// being a lift: reps on it are recorded as 0, and every rep, est.-1RM and volume assertion in four
// classes failed at once. A named loaded lift keeps a test about weight x reps meaning that.
public final class ExerciseTestSupport {

    // A library lift measured in weight and reps, present since V93.
    public static final String LOADED_LIFT = "Barbell Bench Press";

    private ExerciseTestSupport() {
    }

    public static long exerciseIdNamed(JsonNode catalogue, String name) {
        for (JsonNode e : catalogue) {
            if (name.equals(e.get("name").asText())) {
                return e.get("id").asLong();
            }
        }
        throw new AssertionError("No catalogue row named " + name);
    }
}
