package com.worktrac.backend.explore;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface ProgramGalleryRepository extends JpaRepository<ProgramGalleryEntry, Long> {

    /** What Explore shows. Rows that only hold a copy's cover (V234) are never among them. */
    List<ProgramGalleryEntry> findByCreatorIdAndShownTrue(Long creatorId);

    @Query("SELECT e FROM ProgramGalleryEntry e WHERE e.programId IN :ids AND e.coverPhotoId IS NOT NULL")
    List<ProgramGalleryEntry> findWithCoverByProgramIdIn(@Param("ids") Collection<Long> ids);
}
