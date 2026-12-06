package com.worktrac.backend.routine;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * Where a family routine somebody else made sits in one person's Routines list (V140, phase 2a).
 *
 * <p>A routine's position in its OWN person's list stays on the routine ({@link Routine#getSortOrder()}).
 * A family routine is one row shared by the household, so everyone else's position for it lives
 * here, one row per person. A routine's place in a list is never in two homes.
 *
 * <p>Plain ids rather than associations, like {@link RoutineStepTarget}: the routine cascades in the
 * database, and {@code personId} is a soft reference (V140 says why). Every read filters by person.
 */
@Entity
@Table(name = "routine_list_positions")
public class RoutineListPosition {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @Column(name = "routine_id", nullable = false, updatable = false)
    private Long routineId;

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    protected RoutineListPosition() {
    }

    public RoutineListPosition(Long personId, Long routineId, int sortOrder) {
        this.personId = personId;
        this.routineId = routineId;
        this.sortOrder = sortOrder;
    }

    public Long getId() {
        return id;
    }

    public Long getPersonId() {
        return personId;
    }

    public Long getRoutineId() {
        return routineId;
    }

    public int getSortOrder() {
        return sortOrder;
    }

    public void setSortOrder(int sortOrder) {
        this.sortOrder = sortOrder;
    }
}
