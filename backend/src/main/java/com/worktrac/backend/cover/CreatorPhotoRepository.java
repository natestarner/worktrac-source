package com.worktrac.backend.cover;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CreatorPhotoRepository extends JpaRepository<CreatorPhoto, UUID> {

    /** Photos no routine or program shows any more, a copy of one included. */
    @Query("SELECT p.id FROM CreatorPhoto p WHERE p.uploadedAt < :before "
            + "AND NOT EXISTS (SELECT 1 FROM RoutineGalleryEntry r WHERE r.coverPhotoId = p.id) "
            + "AND NOT EXISTS (SELECT 1 FROM ProgramGalleryEntry g WHERE g.coverPhotoId = p.id)")
    List<UUID> findUnusedSince(@Param("before") Instant before);
}
