package com.worktrac.backend.workoutsession;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;

// What every History fingerprint is salted with besides the rows it counts: the History FORMAT
// version and the database's IDENTITY. A month's fingerprint (count + SUM(row_version) per table,
// HistoryFingerprints) changes on every write, but two things change what History says without a
// single row changing -- and without this, a device would keep trusting its old copy:
//
//   - FORMAT_VERSION: what History contains or how it is built -- a new field, a column a
//     migration backfills (a metadata-only ADD does not touch row_version), a change to ordering or
//     rounding in HistoryMonths. BUMP IT IN THE SAME CHANGE. Every device then re-downloads its
//     History once, which is exactly right: the content changed everywhere.
//   - the database's creation time: a point-in-time restore or a copy is a NEW database, and its
//     row_version counter restarts from the backup's value, so it hands out numbers devices have
//     already seen. A month could then reach a count and sum a device already holds with different
//     rows in it. A new database is a new epoch, so every device re-downloads once.
//
// Read from sys.databases, which always shows a login its own database; cached for a few minutes so
// it costs nothing per sync. A restore means a connection-string change and a restart anyway.
@Component
public class HistoryEpoch {

    // ⚠️ Bump when History's CONTENT or SHAPE changes without its rows changing (see above).
    // HistoryFingerprintTest#everyFieldHistorySendsIsCoveredByTheFingerprint names this constant.
    //
    // NOT bumped for HistorySessionDto.routineName (phase 1d, V135), deliberately: the column was added
    // with no backfill, so every workout that existed is null in it -- which the client reads exactly as
    // it reads the field's absence -- and every workout that gains one is stamped by a write that moves
    // its own row_version. No device's copy of any month became wrong, so a bump would only have made
    // every device re-download its whole History for nothing.
    //
    // 2: HistoryEntryDto.routineName. Bumped because the sets it is read from have carried their run and
    // step since V134, so workouts devices already hold gain the field without a row changing.
    //
    // 3: HistorySessionDto.parts, for the same reason: it is read from the same runs.
    //
    // NOT bumped for SetSummaryDto.distance (V178), for routineName's first reason above: no backfill, so
    // every set that existed has none, and one that gains a distance is written, which moves its row_version.
    //
    // NOT bumped for SetSummaryDto.assisted: V189 writes the two exercises it is about, and an exercise's
    // row_version is in the fingerprint of every month that logged it.
    //
    // NOT bumped for SetSummaryDto.warmup (V195), for distance's reason: marking a set writes it.
    //
    // 4: HistorySessionDto.runs, for routineName's second reason: read from runs that already exist.
    //
    // 5: HistoryRunDto.groupKey, for the same reason: runs started together have carried it since V141.
    public static final int FORMAT_VERSION = 5;

    private static final Duration TTL = Duration.ofMinutes(5);

    private final NamedParameterJdbcTemplate jdbc;
    private volatile String cached;
    private volatile long fetchedAt;

    public HistoryEpoch(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public String current() {
        long now = System.nanoTime();
        String value = cached;
        if (value == null || now - fetchedAt > TTL.toNanos()) {
            String created = jdbc.queryForObject(
                    "SELECT CONVERT(VARCHAR(30), create_date, 126) FROM sys.databases WHERE database_id = DB_ID()",
                    new MapSqlParameterSource(), String.class);
            value = "v" + FORMAT_VERSION + "@" + created;
            cached = value;
            fetchedAt = now;
        }
        return value;
    }
}
