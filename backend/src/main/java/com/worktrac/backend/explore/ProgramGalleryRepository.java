package com.worktrac.backend.explore;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ProgramGalleryRepository extends JpaRepository<ProgramGalleryEntry, Long> {

    List<ProgramGalleryEntry> findByCreatorId(Long creatorId);
}
