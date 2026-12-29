package com.worktrac.backend.explore;

import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RoutineGalleryRepository extends JpaRepository<RoutineGalleryEntry, Long> {

    /** What Explore shows. Rows that only hold a copy's cover (V234) are never among them. */
    List<RoutineGalleryEntry> findByCreatorIdAndShownTrue(Long creatorId);

    @Query("SELECT e FROM RoutineGalleryEntry e WHERE e.routineId IN :ids AND e.coverPhotoId IS NOT NULL")
    List<RoutineGalleryEntry> findWithCoverByRoutineIdIn(@Param("ids") Collection<Long> ids);

    boolean existsByRoutineIdAndShownTrue(Long routineId);
}
