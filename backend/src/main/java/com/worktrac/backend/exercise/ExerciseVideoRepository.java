package com.worktrac.backend.exercise;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Reads and writes {@code exercise_videos} (V94). JdbcTemplate rather than an entity, like
 * {@link ExerciseMuscleWriter}: the rows are small and read in one batch.
 *
 * <p>A LIBRARY exercise's row arrives by migration. A household's own has one once somebody adds a YouTube link
 * ({@link OwnExerciseVideos}) or adds a shared routine whose exercise has one ({@link SharedExercises}). Writing this
 * table never touches {@code exercises}, so no device re-downloads History for a video.
 *
 * <p>⚠️ Every read that shows a video asks {@link #PLAYABLE}: a video turned off (V230) is hidden everywhere at once.
 */
@Repository
public class ExerciseVideoRepository {

    // SQL Server takes at most 2100 parameters in one statement.
    private static final int MAX_IDS = 1000;

    // The collation is the column's in V230: a YouTube id is case-sensitive.
    static final String TURNED_OFF = "EXISTS (SELECT 1 FROM turned_off_videos t "
            + "WHERE t.video_id = v.video_id COLLATE Latin1_General_100_BIN2)";
    private static final String PLAYABLE = "CASE WHEN v.status = 'active' AND NOT " + TURNED_OFF + " THEN 1 ELSE 0 END";
    private static final String SELECT = "SELECT v.exercise_id, v.provider, v.video_id, v.start_seconds, v.source_label, "
            + "v.is_tall, ISNULL(s.video_from_share, 0) AS video_from_share, " + PLAYABLE + " AS playable "
            + "FROM exercise_videos v JOIN exercises e ON e.id = v.exercise_id "
            + "LEFT JOIN exercise_sources s ON s.exercise_id = v.exercise_id ";

    /** A row as the checker needs it. {@code libraryName} is null for a household's own exercise: its name is private. */
    public record VideoRow(long id, String libraryName, String videoId, String status) {
    }

    private final JdbcTemplate jdbc;

    public ExerciseVideoRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Every library video and this account's own, by exercise id -- ONE query for the whole catalogue, like
     * {@link ExerciseMuscleResolver#forAccount}. At most one row per exercise.
     */
    public Map<Long, ExerciseVideo> forAccount(Long accountId) {
        Map<Long, ExerciseVideo> result = new HashMap<>();
        jdbc.query(SELECT + "WHERE e.account_id IS NULL OR e.account_id = ?", into(result), accountId);
        return result;
    }

    /** The videos of these exercises, whoever's they are: a shared routine's, and its copy's. */
    public Map<Long, ExerciseVideo> forExercises(Collection<Long> exerciseIds) {
        Map<Long, ExerciseVideo> result = new HashMap<>();
        List<Long> ids = exerciseIds.stream().distinct().toList();
        for (int from = 0; from < ids.size(); from += MAX_IDS) {
            List<Long> batch = ids.subList(from, Math.min(from + MAX_IDS, ids.size()));
            String places = String.join(",", batch.stream().map(id -> "?").toList());
            jdbc.query(SELECT + "WHERE v.exercise_id IN (" + places + ")", into(result), batch.toArray());
        }
        return result;
    }

    /** The video of one exercise, or null -- the single-row create/rename responses. */
    public ExerciseVideo forExercise(Long exerciseId) {
        return exerciseId == null ? null : forExercises(List.of(exerciseId)).get(exerciseId);
    }

    private static RowCallbackHandler into(Map<Long, ExerciseVideo> result) {
        return rs -> result.put(rs.getLong("exercise_id"), new ExerciseVideo(new ExerciseVideoDto(
                rs.getString("provider"),
                rs.getString("video_id"),
                (Integer) rs.getObject("start_seconds"),
                rs.getString("source_label"),
                rs.getBoolean("is_tall"),
                rs.getBoolean("video_from_share")), rs.getBoolean("playable")));
    }

    /** Sets one of a household's OWN exercises' video. The caller has checked whose it is, and with YouTube. */
    void save(Long exerciseId, ExerciseVideoDto video, Instant checkedAt) {
        LocalDateTime checked = LocalDateTime.ofInstant(checkedAt, ZoneOffset.UTC);
        int updated = jdbc.update("""
                UPDATE exercise_videos SET video_id = ?, start_seconds = ?, source_label = ?, is_tall = ?,
                       status = 'active', checked_at = ?
                WHERE exercise_id = ?
                """, video.videoId(), video.startSeconds(), video.sourceLabel(), video.tall(), checked, exerciseId);
        if (updated == 0) {
            jdbc.update("""
                    INSERT INTO exercise_videos (exercise_id, video_id, start_seconds, source_label, is_tall, checked_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """, exerciseId, video.videoId(), video.startSeconds(), video.sourceLabel(), video.tall(), checked);
        }
    }

    void remove(Long exerciseId) {
        jdbc.update("DELETE FROM exercise_videos WHERE exercise_id = ?", exerciseId);
    }

    /** Every video for the checker, playable or not: the library's, and those on households' own exercises. */
    public List<VideoRow> allForCheck() {
        return jdbc.query("""
                SELECT v.id, CASE WHEN e.account_id IS NULL THEN e.name END AS library_name, v.video_id, v.status
                FROM exercise_videos v
                JOIN exercises e ON e.id = v.exercise_id
                WHERE e.account_id IS NULL OR e.is_deleted = 0
                ORDER BY v.id
                """, (rs, i) -> new VideoRow(
                rs.getLong("id"),
                rs.getString("library_name"),
                rs.getString("video_id"),
                rs.getString("status")));
    }

    /**
     * A library exercise with no video to show: none was ever found ({@code videoId} null), or the
     * checker hid the one it had ({@code status} 'unavailable'), or it is turned off (V230). {@code peopleUsing} is how many
     * people have ever logged it, across every account -- the admin's curation order.
     */
    public record MissingVideoRow(long exerciseId, String exerciseName, String videoId, String status,
                                  Instant checkedAt, int peopleUsing) {
    }

    /**
     * The admin portal's curation queue (AdminController, read-only): every library exercise
     * without an ACTIVE video, most-used first. Deliberately reads across accounts for the
     * people count, like every admin read; it returns a count, never who.
     */
    public List<MissingVideoRow> libraryWithoutActiveVideo() {
        return jdbc.query("""
                SELECT e.id, e.name, v.video_id, v.status, v.checked_at,
                       (SELECT COUNT(DISTINCT ws.person_id) FROM workout_sets ws WHERE ws.exercise_id = e.id) AS people
                FROM exercises e
                LEFT JOIN exercise_videos v ON v.exercise_id = e.id
                WHERE e.account_id IS NULL AND (v.id IS NULL OR v.status <> 'active' OR %s)
                ORDER BY people DESC, e.name, e.id
                """.formatted(TURNED_OFF), (rs, i) -> {
            LocalDateTime checked = rs.getObject("checked_at", LocalDateTime.class);
            return new MissingVideoRow(
                    rs.getLong("id"),
                    rs.getString("name"),
                    rs.getString("video_id"),
                    rs.getString("status"),
                    checked == null ? null : checked.toInstant(ZoneOffset.UTC),
                    rs.getInt("people"));
        });
    }

    /** How many library exercises there are, and how many have an active video. */
    public int[] libraryVideoCounts() {
        // A join, not TURNED_OFF: SQL Server refuses a subquery inside a SUM.
        return jdbc.queryForObject("""
                SELECT COUNT(*) AS library,
                       SUM(CASE WHEN v.status = 'active' AND t.video_id IS NULL THEN 1 ELSE 0 END) AS with_video
                FROM exercises e
                LEFT JOIN exercise_videos v ON v.exercise_id = e.id
                LEFT JOIN turned_off_videos t ON t.video_id = v.video_id COLLATE Latin1_General_100_BIN2
                WHERE e.account_id IS NULL
                """, (rs, i) -> new int[] {rs.getInt("library"), rs.getInt("with_video")});
    }

    /**
     * Records a definite answer from the checker, unless the exercise has been given another video since. Instants are
     * written as UTC (backend-core.md).
     */
    public void markChecked(long id, String videoId, String status, Instant checkedAt) {
        jdbc.update("UPDATE exercise_videos SET status = ?, checked_at = ? "
                        + "WHERE id = ? AND video_id COLLATE Latin1_General_100_BIN2 = ?",
                status, LocalDateTime.ofInstant(checkedAt, ZoneOffset.UTC), id, videoId);
    }
}
