package com.worktrac.backend.routine;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/**
 * One of a routine's circuits (V206): a group of Workout steps with its own name, rounds and rest. Only a
 * routine that needs them has any; {@link RoutineCircuits} is the one reader and writer.
 */
@Entity
@Table(name = "routine_circuits")
public class RoutineCircuit {

    public static final int ROUNDS_MAX = 20;
    public static final int NAME_MAX = 30;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "routine_id", nullable = false, updatable = false)
    private Routine routine;

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    @Column(name = "name", length = NAME_MAX)
    private String name;

    @Column(name = "rounds", nullable = false)
    private int rounds = 1;

    @Column(name = "one_at_a_time", nullable = false)
    private boolean oneAtATime;

    @Column(name = "round_rest_seconds")
    private Integer roundRestSeconds;

    @Column(name = "round_rest_until_ready", nullable = false)
    private boolean roundRestUntilReady;

    @Column(name = "rest_after_seconds")
    private Integer restAfterSeconds;

    @Column(name = "rest_after_until_ready", nullable = false)
    private boolean restAfterUntilReady;

    // On a routine added from a link: the source routine's circuit this one came from. No foreign key.
    @Column(name = "source_circuit_id")
    private Long sourceCircuitId;

    protected RoutineCircuit() {
    }

    RoutineCircuit(Routine routine) {
        this.routine = routine;
    }

    /** Everything a person sets on it, at once ({@link CircuitDto} normalizes the values). */
    void write(int sortOrder, CircuitDto values) {
        this.sortOrder = sortOrder;
        this.name = values.name();
        this.rounds = Math.max(1, Math.min(ROUNDS_MAX, values.rounds()));
        this.oneAtATime = values.oneAtATime();
        this.roundRestSeconds = values.roundRestSeconds();
        this.roundRestUntilReady = values.roundRestUntilReady();
        this.restAfterSeconds = values.restAfterSeconds();
        this.restAfterUntilReady = values.restAfterUntilReady();
    }

    public Long getId() {
        return id;
    }

    public int getSortOrder() {
        return sortOrder;
    }

    public String getName() {
        return name;
    }

    public int getRounds() {
        return rounds;
    }

    public boolean isOneAtATime() {
        return oneAtATime;
    }

    public Integer getRoundRestSeconds() {
        return roundRestSeconds;
    }

    public boolean isRoundRestUntilReady() {
        return roundRestUntilReady;
    }

    public Integer getRestAfterSeconds() {
        return restAfterSeconds;
    }

    public boolean isRestAfterUntilReady() {
        return restAfterUntilReady;
    }

    Long getSourceCircuitId() {
        return sourceCircuitId;
    }

    void setSourceCircuitId(Long sourceCircuitId) {
        this.sourceCircuitId = sourceCircuitId;
    }
}
