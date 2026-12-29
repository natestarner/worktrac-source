package com.worktrac.backend.exercise;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Which shared exercise one of a household's own came from (V229, which says what each link means). */
@Repository
public class ExerciseSourceRepository {

    static final String FOLLOWS = "follows";
    static final String FILLS = "fills";
    static final String OWN = "own";

    // SQL Server takes at most 2100 parameters in one statement.
    private static final int MAX_IDS = 1000;

    /** @param link one of the three above */
    record Source(Long exerciseId, String link) {
    }

    private final JdbcTemplate jdbc;

    public ExerciseSourceRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** This household's exercises that came from this one, oldest first. */
    List<Long> copiesIn(Long accountId, Long sourceExerciseId) {
        return jdbc.queryForList("""
                SELECT s.exercise_id FROM exercise_sources s JOIN exercises e ON e.id = s.exercise_id
                WHERE s.source_exercise_id = ? AND e.account_id = ? AND e.is_deleted = 0
                ORDER BY s.exercise_id
                """, Long.class, sourceExerciseId, accountId);
    }

    Map<Long, Source> forExercises(Collection<Long> exerciseIds) {
        Map<Long, Source> result = new HashMap<>();
        List<Long> ids = exerciseIds.stream().distinct().toList();
        for (int from = 0; from < ids.size(); from += MAX_IDS) {
            List<Long> batch = ids.subList(from, Math.min(from + MAX_IDS, ids.size()));
            String places = String.join(",", batch.stream().map(id -> "?").toList());
            jdbc.query("SELECT exercise_id, source_exercise_id, link FROM exercise_sources WHERE exercise_id IN (" + places + ")",
                    rs -> {
                        result.put(rs.getLong("exercise_id"), new Source(rs.getLong("source_exercise_id"), rs.getString("link")));
                    }, batch.toArray());
        }
        return result;
    }

    void add(Long exerciseId, Long sourceExerciseId, String link) {
        jdbc.update("INSERT INTO exercise_sources (exercise_id, source_exercise_id, link) VALUES (?, ?, ?)",
                exerciseId, sourceExerciseId, link);
    }

    /** The person changed this exercise themselves, so no update changes it again. Nothing for one that isn't a copy. */
    void nowTheirs(Long exerciseId) {
        jdbc.update("UPDATE exercise_sources SET link = 'own' WHERE exercise_id = ?", exerciseId);
    }

    void videoFromShare(Long exerciseId, boolean fromShare) {
        jdbc.update("UPDATE exercise_sources SET video_from_share = ? WHERE exercise_id = ?", fromShare, exerciseId);
    }
}
