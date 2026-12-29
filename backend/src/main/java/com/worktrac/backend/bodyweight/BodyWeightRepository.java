package com.worktrac.backend.bodyweight;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface BodyWeightRepository extends JpaRepository<BodyWeight, Long> {

    List<BodyWeight> findByPersonIdOrderByWeighedOnDesc(Long personId);

    Optional<BodyWeight> findByPersonIdAndWeighedOn(Long personId, LocalDate weighedOn);

    @Modifying
    @Query("DELETE FROM BodyWeight b WHERE b.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
