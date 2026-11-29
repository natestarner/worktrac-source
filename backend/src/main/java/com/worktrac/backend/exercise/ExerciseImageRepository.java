package com.worktrac.backend.exercise;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Reads {@code exercise_images} (V110/V111): the key of a LIBRARY exercise's drawn thumbnail, which
 * the client turns into {@code /exercise-images/<key>.webp}. Like {@link ExerciseAliasRepository}:
 * one query for the whole catalogue, library rows only, and nothing writes the table but migrations.
 */
@Repository
public class ExerciseImageRepository {

    private final JdbcTemplate jdbc;

    public ExerciseImageRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Every library exercise's image key, by exercise id. */
    public Map<Long, String> byExercise() {
        Map<Long, String> result = new HashMap<>();
        jdbc.query("""
                SELECT i.exercise_id, i.image_key
                FROM exercise_images i
                JOIN exercises e ON e.id = i.exercise_id
                WHERE e.account_id IS NULL
                """, rs -> {
            result.put(rs.getLong("exercise_id"), rs.getString("image_key"));
        });
        return result;
    }

    /** One exercise's image key, or null -- the single-row create/rename responses. */
    public String forExercise(Long exerciseId) {
        if (exerciseId == null) {
            return null;
        }
        List<String> keys = jdbc.queryForList("""
                SELECT i.image_key
                FROM exercise_images i
                JOIN exercises e ON e.id = i.exercise_id
                WHERE i.exercise_id = ? AND e.account_id IS NULL
                """, String.class, exerciseId);
        return keys.isEmpty() ? null : keys.get(0);
    }
}
