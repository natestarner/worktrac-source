package com.worktrac.backend.routinegroup;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface RoutineGroupRepository extends JpaRepository<RoutineGroup, Long> {

    Optional<RoutineGroup> findByAccountIdAndGroupKey(Long accountId, String groupKey);

    /** The household's groups still being played: not ended, the starter's phone heard from since {@code seenAfter}. */
    @Query("""
            select g from RoutineGroup g
            where g.accountId = :accountId and g.endedAt is null and g.starterSeenAt > :seenAfter
            order by g.startedAt desc, g.id desc
            """)
    List<RoutineGroup> findLive(@Param("accountId") Long accountId, @Param("seenAfter") Instant seenAfter);

    /** Groups this household finished with long ago; their members go with them (ON DELETE CASCADE). */
    @Modifying
    @Query(value = "DELETE FROM routine_groups WHERE account_id = :accountId AND updated_at < :before",
            nativeQuery = true)
    int deleteOlderThan(@Param("accountId") Long accountId, @Param("before") java.time.LocalDateTime before);
}
