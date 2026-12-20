package com.worktrac.backend.explore;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CreatorRepository extends JpaRepository<Creator, Long> {

    Optional<Creator> findByKey(String key);

    Optional<Creator> findFirstByLoginUserId(Long loginUserId);
}
