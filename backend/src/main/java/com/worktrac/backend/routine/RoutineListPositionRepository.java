package com.worktrac.backend.routine;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface RoutineListPositionRepository extends JpaRepository<RoutineListPosition, Long> {

    // Every position one person has: what the Routines list and reorder read, in one statement keyed
    // on the person (UX_routine_list_positions_person_routine), never an IN list of routine ids.
    List<RoutineListPosition> findByPersonId(Long personId);

    // Who has already placed one routine: a repeat share writes no second row
    // (IX_routine_list_positions_routine).
    List<RoutineListPosition> findByRoutineId(Long routineId);

    // The head of the person's positions, for placing a new routine above everything in their list.
    @Query("SELECT MIN(p.sortOrder) FROM RoutineListPosition p WHERE p.personId = :personId")
    Optional<Integer> findTopSortOrder(@Param("personId") Long personId);

    // Family switched off: nobody else sees the routine, so nobody else places it.
    @Modifying
    @Query("DELETE FROM RoutineListPosition p WHERE p.routineId = :routineId")
    void deleteByRoutineId(@Param("routineId") Long routineId);

    // A person removed from the household takes their positions with them (person_id has no FK, V140).
    @Modifying
    @Query("DELETE FROM RoutineListPosition p WHERE p.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
