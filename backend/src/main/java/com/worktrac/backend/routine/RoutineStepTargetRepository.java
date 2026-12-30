package com.worktrac.backend.routine;

import jakarta.persistence.QueryHint;
import org.hibernate.jpa.HibernateHints;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.QueryHints;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface RoutineStepTargetRepository extends JpaRepository<RoutineStepTarget, Long> {

    // ⚠️ Both statements reach the later sets by index, whatever SQL Server would choose. A plan compiled for
    // somebody with no targets expects one row, and for one row it reads routine_step_target_sets whole; kept
    // for somebody with 240 targets, it read the whole table 240 times. On lower that was most of the 21
    // seconds eight phones each waited for a list of 30 routines (2026-12-28). rst1_0 and ls1_0 are Hibernate's
    // names for the two tables: if they change, SQL Server refuses the statement and every routine test fails.
    // RoutineListQueryCostTest pins the plan.
    String SEEK = "TABLE HINT(rst1_0, FORCESEEK), TABLE HINT(ls1_0, FORCESEEK)";

    // Every target one person has, on every routine: what the Routines list reads, in one statement
    // keyed on the person (IX_routine_step_targets_person), never an IN list of step ids that grows
    // with the routines (backend-core.md, "Never bind an id list that grows").
    // The later sets come in the same statement: fetched lazily they would be one query per target.
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = SEEK))
    @Query("SELECT t FROM RoutineStepTarget t LEFT JOIN FETCH t.laterSets WHERE t.personId = :personId")
    List<RoutineStepTarget> findByPersonId(@Param("personId") Long personId);

    // One person's targets on one routine's steps.
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = SEEK))
    @Query("SELECT t FROM RoutineStepTarget t LEFT JOIN FETCH t.laterSets WHERE t.personId = :personId AND t.stepId IN "
            + "(SELECT re.id FROM RoutineExercise re WHERE re.routine.id = :routineId)")
    List<RoutineStepTarget> findForRoutine(@Param("personId") Long personId, @Param("routineId") Long routineId);

    // Everybody's targets on one routine's steps.
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE, value = SEEK))
    @Query("SELECT t FROM RoutineStepTarget t LEFT JOIN FETCH t.laterSets WHERE t.stepId IN "
            + "(SELECT re.id FROM RoutineExercise re WHERE re.routine.id = :routineId)")
    List<RoutineStepTarget> findForRoutine(@Param("routineId") Long routineId);

    // A person removed from the household takes their targets with them (person_id has no FK, V139); the
    // later sets cascade from each target (V176).
    @Modifying
    @Query("DELETE FROM RoutineStepTarget t WHERE t.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
