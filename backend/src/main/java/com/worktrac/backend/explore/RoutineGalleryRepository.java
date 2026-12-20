package com.worktrac.backend.explore;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RoutineGalleryRepository extends JpaRepository<RoutineGalleryEntry, Long> {

    List<RoutineGalleryEntry> findByCreatorId(Long creatorId);

    boolean existsByRoutineIdAndShownTrue(Long routineId);
}
