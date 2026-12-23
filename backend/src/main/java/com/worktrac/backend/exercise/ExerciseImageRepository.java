package com.worktrac.backend.exercise;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Reads and writes {@code exercise_images} (V110): the key of an exercise's picture, which the client
 * turns into {@code /exercise-images/<key>.webp} or one of its own simple icons
 * ({@link ExercisePictures}).
 *
 * <p>A LIBRARY exercise's row arrives by migration and is never written here. A household's own
 * exercise has a row once somebody picks a picture for it, always one the library or the icon set
 * already has. Writing this table never touches {@code exercises}, so it moves no
 * {@code row_version} and no device re-downloads History for a picture.
 */
@Repository
public class ExerciseImageRepository {

    // SQL Server takes at most 2100 parameters in one statement.
    private static final int MAX_IDS = 1000;

    private final JdbcTemplate jdbc;

    public ExerciseImageRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Every library exercise's image key plus this account's own, by exercise id: one query. */
    public Map<Long, String> forAccount(Long accountId) {
        Map<Long, String> result = new HashMap<>();
        jdbc.query("""
                SELECT i.exercise_id, i.image_key
                FROM exercise_images i
                JOIN exercises e ON e.id = i.exercise_id
                WHERE e.account_id IS NULL OR e.account_id = ?
                """, into(result), accountId);
        return result;
    }

    /** The image keys of these exercises, whoever's they are: a shared routine's steps. */
    public Map<Long, String> forExercises(Collection<Long> exerciseIds) {
        Map<Long, String> result = new HashMap<>();
        List<Long> ids = exerciseIds.stream().distinct().toList();
        for (int from = 0; from < ids.size(); from += MAX_IDS) {
            List<Long> batch = ids.subList(from, Math.min(from + MAX_IDS, ids.size()));
            String places = String.join(",", batch.stream().map(id -> "?").toList());
            jdbc.query("SELECT exercise_id, image_key FROM exercise_images WHERE exercise_id IN (" + places + ")",
                    into(result), batch.toArray());
        }
        return result;
    }

    /** One exercise's image key, or null -- the single-row create/rename responses. */
    public String forExercise(Long exerciseId) {
        if (exerciseId == null) {
            return null;
        }
        List<String> keys = jdbc.queryForList(
                "SELECT image_key FROM exercise_images WHERE exercise_id = ?", String.class, exerciseId);
        return keys.isEmpty() ? null : keys.get(0);
    }

    /** Whether the library has a drawing with this key. Binary-collated, as the column's CHECK is. */
    boolean isLibraryKey(String key) {
        Integer found = jdbc.queryForObject("""
                SELECT COUNT(*)
                FROM exercise_images i
                JOIN exercises e ON e.id = i.exercise_id
                WHERE e.account_id IS NULL AND i.image_key COLLATE Latin1_General_BIN = ?
                """, Integer.class, key);
        return found != null && found > 0;
    }

    /** Sets one of the household's OWN exercises' picture. The caller has checked whose it is. */
    void save(Long exerciseId, String key) {
        int updated = jdbc.update("UPDATE exercise_images SET image_key = ? WHERE exercise_id = ?", key, exerciseId);
        if (updated == 0) {
            jdbc.update("INSERT INTO exercise_images (exercise_id, image_key) VALUES (?, ?)", exerciseId, key);
        }
    }

    void remove(Long exerciseId) {
        jdbc.update("DELETE FROM exercise_images WHERE exercise_id = ?", exerciseId);
    }

    private static RowCallbackHandler into(Map<Long, String> result) {
        return rs -> result.put(rs.getLong("exercise_id"), rs.getString("image_key"));
    }
}
