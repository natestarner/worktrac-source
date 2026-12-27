package com.worktrac.backend.routine;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

/**
 * One of a routine's circuits, on the way in and out (V206): a group of Workout exercises with its own
 * name, rounds and rest. In the order they play.
 *
 * <p>{@code id} is the circuit's own and lasting, like a step's. In a request null, or an id that isn't one
 * of this routine's, is a new circuit. On a shared routine it is the circuit's place from 1: nobody else's
 * ids go out.
 *
 * <p>{@code name} is null when nobody named it; the app then calls it by its number. {@code oneAtATime} is
 * straight sets: every set of one exercise, then the next. {@code restAfterSeconds} is the rest before the
 * next circuit, and means nothing on the last one.
 */
public record CircuitDto(
        Long id,
        @Size(max = RoutineCircuit.NAME_MAX, message = "must be 30 characters or fewer") String name,
        @Min(value = 1, message = "must be 1 or more")
        @Max(value = RoutineCircuit.ROUNDS_MAX, message = "must be 20 or fewer") int rounds,
        boolean oneAtATime,
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = 3599, message = "must be 59:59 or less") Integer roundRestSeconds,
        boolean roundRestUntilReady,
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = 3599, message = "must be 59:59 or less") Integer restAfterSeconds,
        boolean restAfterUntilReady) {

    /** The most one routine can hold: as many as it can hold exercises. */
    static final int MAX = 100;
    static final String MAX_MESSAGE = "cannot hold more than 100 circuits";

    /** A blank name is none, and so is a rest of 0. */
    public CircuitDto {
        name = name == null || name.isBlank() ? null : name.trim();
        roundRestSeconds = noneIfZero(roundRestSeconds);
        restAfterSeconds = noneIfZero(restAfterSeconds);
    }

    // Below 0 is kept, for the bounds above to refuse.
    private static Integer noneIfZero(Integer seconds) {
        return seconds != null && seconds == 0 ? null : seconds;
    }

    static CircuitDto from(RoutineCircuit circuit) {
        return new CircuitDto(circuit.getId(), circuit.getName(), circuit.getRounds(), circuit.isOneAtATime(),
                circuit.getRoundRestSeconds(), circuit.isRoundRestUntilReady(),
                circuit.getRestAfterSeconds(), circuit.isRestAfterUntilReady());
    }

    CircuitDto withId(Long newId) {
        return new CircuitDto(newId, name, rounds, oneAtATime, roundRestSeconds, roundRestUntilReady,
                restAfterSeconds, restAfterUntilReady);
    }

    CircuitDto withRounds(int newRounds, Integer rest, boolean untilReady) {
        return new CircuitDto(id, name, newRounds, oneAtATime, rest, untilReady, restAfterSeconds, restAfterUntilReady);
    }

    /**
     * Whether {@code routines.rounds} says all there is to say about it: no name, every exercise in turn, and
     * rounds an older app can hold too. Not on a self-paced routine, where {@code rounds} has always been
     * hidden: a superset there is a circuit, or a routine that was once timed would show rounds nobody set.
     */
    boolean isPlain(boolean timed) {
        return name == null && !oneAtATime && rounds <= (timed ? Routine.ROUNDS_MAX : 1);
    }
}
