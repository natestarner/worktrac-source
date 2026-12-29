package com.worktrac.backend.exercise;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * The videos Huddle has turned off (V230), from the admin portal. {@link ExerciseVideoRepository} hides them everywhere
 * and {@link OwnExerciseVideos} refuses to add one again. The column's collation is binary, so ids compare exactly.
 */
@Repository
public class TurnedOffVideoRepository {

    /** @param exercises how many exercises have it, in every household and the library */
    public record TurnedOffVideo(String videoId, Instant turnedOffAt, String turnedOffBy, int exercises) {
    }

    private final JdbcTemplate jdbc;

    public TurnedOffVideoRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<TurnedOffVideo> all() {
        return jdbc.query("""
                SELECT t.video_id, t.turned_off_at, t.turned_off_by,
                       (SELECT COUNT(*) FROM exercise_videos v
                        WHERE v.video_id COLLATE Latin1_General_100_BIN2 = t.video_id) AS exercises
                FROM turned_off_videos t
                ORDER BY t.turned_off_at DESC, t.video_id
                """, (rs, i) -> new TurnedOffVideo(rs.getString("video_id"),
                rs.getObject("turned_off_at", LocalDateTime.class).toInstant(ZoneOffset.UTC),
                rs.getString("turned_off_by"), rs.getInt("exercises")));
    }

    boolean isTurnedOff(String videoId) {
        Integer found = jdbc.queryForObject("SELECT COUNT(*) FROM turned_off_videos WHERE video_id = ?", Integer.class, videoId);
        return found != null && found > 0;
    }

    /** Turning off one that already is leaves the first record. */
    public void turnOff(String videoId, Instant at, String by) {
        if (!isTurnedOff(videoId)) {
            jdbc.update("INSERT INTO turned_off_videos (video_id, turned_off_at, turned_off_by) VALUES (?, ?, ?)",
                    videoId, LocalDateTime.ofInstant(at, ZoneOffset.UTC), by);
        }
    }

    public void turnOn(String videoId) {
        jdbc.update("DELETE FROM turned_off_videos WHERE video_id = ?", videoId);
    }
}
