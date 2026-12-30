package com.worktrac.backend.program;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;

public interface ProgramEntryRepository extends JpaRepository<ProgramEntry, Long> {

    // The order they happened in, not the order they arrived: an entry queued offline lands late.
    @Query("SELECT e FROM ProgramEntry e WHERE e.programPersonId IN :ids ORDER BY e.happenedAt ASC, e.id ASC")
    List<ProgramEntry> findFor(@Param("ids") Collection<Long> programPersonIds);

    /**
     * Adds an entry unless its key is already here, in one statement: a queued entry sent twice, even with
     * both copies in flight, is saved once and neither fails. The locks are what make the second copy wait
     * and then find the first.
     */
    @Modifying(flushAutomatically = true)
    @Query(value = "INSERT INTO program_entries (program_person_id, client_key, kind, lap, week, "
            + "program_workout_id, routine_name, happened_at, created_at) "
            + "SELECT :programPersonId, :key, :kind, :lap, :week, :workoutId, :routineName, :happenedAt, :createdAt "
            + "WHERE NOT EXISTS (SELECT 1 FROM program_entries WITH (UPDLOCK, HOLDLOCK) WHERE client_key = :key)",
            nativeQuery = true)
    void addOnce(@Param("programPersonId") Long programPersonId, @Param("key") String key, @Param("kind") String kind,
                 @Param("lap") int lap, @Param("week") Integer week, @Param("workoutId") Long workoutId,
                 @Param("routineName") String routineName, @Param("happenedAt") Instant happenedAt,
                 @Param("createdAt") Instant createdAt);
}
