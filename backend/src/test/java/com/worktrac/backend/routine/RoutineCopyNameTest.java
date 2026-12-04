package com.worktrac.backend.routine;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

// The name a copy gets when it lands on the routine's OWN person (RoutineService.copyName): the
// way file copies are named, so the two routines can be told apart in one list.
class RoutineCopyNameTest {

    @Test
    void theFirstCopyIsNamedCopy() {
        assertEquals("Push Day (copy)", RoutineService.copyName("Push Day", List.of("Push Day")));
    }

    @Test
    void laterCopiesAreNumberedFromTwo() {
        assertEquals("Push Day (copy 2)",
                RoutineService.copyName("Push Day", List.of("Push Day", "Push Day (copy)")));
        assertEquals("Push Day (copy 3)",
                RoutineService.copyName("Push Day", List.of("Push Day", "Push Day (copy)", "Push Day (copy 2)")));
    }

    @Test
    void aCopyOfACopyCountsOnFromTheOriginalInsteadOfStacking() {
        List<String> taken = List.of("Push Day", "Push Day (copy)", "Push Day (copy 2)");
        assertEquals("Push Day (copy 3)", RoutineService.copyName("Push Day (copy)", taken));
        assertEquals("Push Day (copy 3)", RoutineService.copyName("Push Day (copy 2)", taken));
    }

    @Test
    void aFreedNameIsUsedAgain() {
        // "(copy)" was deleted; the next copy takes its place rather than counting past it.
        assertEquals("Push Day (copy)",
                RoutineService.copyName("Push Day", List.of("Push Day", "Push Day (copy 2)")));
    }

    @Test
    void namesAreComparedIgnoringCaseAsTheDatabaseDoes() {
        assertEquals("Push Day (copy 2)",
                RoutineService.copyName("Push Day", List.of("Push Day", "push day (COPY)")));
    }

    @Test
    void aNameNearTheLimitGivesUpItsEndNeverTheSuffix() {
        String longName = "x".repeat(RoutineService.NAME_MAX);
        String copy = RoutineService.copyName(longName, List.of(longName));
        assertEquals(RoutineService.NAME_MAX, copy.length());
        assertEquals("x".repeat(RoutineService.NAME_MAX - " (copy)".length()) + " (copy)", copy);
    }

    @Test
    void parenthesesThatAreNotACopySuffixAreKept() {
        assertEquals("Legs (heavy) (copy)", RoutineService.copyName("Legs (heavy)", List.of("Legs (heavy)")));
    }
}
