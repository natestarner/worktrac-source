package com.worktrac.backend.routine;

import jakarta.persistence.QueryHint;
import org.hibernate.jpa.HibernateHints;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.QueryHints;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface RoutineExerciseRepository extends JpaRepository<RoutineExercise, Long> {

    // Is this step (still) one of this routine's? A set logged at a step that has since been taken out
    // of the routine -- or a step id from somewhere else entirely -- is kept in its run at no step.
    boolean existsByIdAndRoutine_Id(Long id, Long routineId);

    boolean existsByIdAndSection(Long id, String section);

    // The routine's first step for this exercise, if it has one.
    Optional<RoutineExercise> findFirstByRoutine_IdAndExercise_IdOrderBySortOrderAscIdAsc(Long routineId, Long exerciseId);

    /** Fills in the alternatives of the steps of routines already read, for a list of them (RoutineListOrder). */
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE,
            value = RoutineRepository.LOOP_JOIN + ", TABLE HINT(re1_0, FORCESEEK), TABLE HINT(a1_0, FORCESEEK)"))
    @Query("SELECT s FROM RoutineExercise s LEFT JOIN FETCH s.alternatives a LEFT JOIN FETCH a.exercise "
            + "WHERE s.routine.id IN :ids")
    List<RoutineExercise> fetchAlternativesOf(@Param("ids") Collection<Long> ids);

    /** The same for the reps of their planned sets (V226). */
    @QueryHints(@QueryHint(name = HibernateHints.HINT_QUERY_DATABASE,
            value = RoutineRepository.LOOP_JOIN + ", TABLE HINT(re1_0, FORCESEEK), TABLE HINT(ls1_0, FORCESEEK)"))
    @Query("SELECT s FROM RoutineExercise s LEFT JOIN FETCH s.laterSets WHERE s.routine.id IN :ids")
    List<RoutineExercise> fetchPlannedSetsOf(@Param("ids") Collection<Long> ids);

    // The steps where this exercise stands in for the step's own: the ones this person chose it at first
    // (V183), then the ones that offer it (V182), each in the routine's order.
    @Query("SELECT s.id FROM RoutineExercise s WHERE s.routine.id = :routineId AND ("
            + "EXISTS (SELECT 1 FROM RoutineStepChoice c WHERE c.stepId = s.id AND c.personId = :personId "
            + "AND c.exercise.id = :exerciseId) "
            + "OR EXISTS (SELECT 1 FROM RoutineStepAlternative a WHERE a.step = s AND a.exercise.id = :exerciseId)) "
            + "ORDER BY CASE WHEN EXISTS (SELECT 1 FROM RoutineStepChoice c2 WHERE c2.stepId = s.id "
            + "AND c2.personId = :personId AND c2.exercise.id = :exerciseId) THEN 0 ELSE 1 END, s.sortOrder, s.id")
    List<Long> findStepsItStandsInAt(@Param("routineId") Long routineId, @Param("personId") Long personId,
                                     @Param("exerciseId") Long exerciseId);
}
