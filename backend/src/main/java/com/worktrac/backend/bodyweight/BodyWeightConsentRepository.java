package com.worktrac.backend.bodyweight;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Set;

public interface BodyWeightConsentRepository extends JpaRepository<BodyWeightConsent, Long> {

    /** Everyone in a household who has it on: one query for the people list. */
    @Query("SELECT c.personId FROM BodyWeightConsent c WHERE c.personId IN "
            + "(SELECT p.id FROM Person p WHERE p.account.id = :accountId)")
    Set<Long> findPersonIdsByAccount(@Param("accountId") Long accountId);
}
