package com.worktrac.backend.routine;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * An App Store build from before timed routines saves a routine without any step settings. These pin
 * how {@link LegacyStepCarryOver} keeps them, so the save cannot wipe a timed routine's times.
 */
class LegacyStepCarryOverTest {

    private static final StepPlan BIKE_FIVE = new StepPlan("timed", 300, 60, "level 8");
    private static final StepPlan BIKE_TWO = new StepPlan("timed", 120, null, null);
    private static final StepPlan PUSH_UPS = new StepPlan("open", null, 30, null);

    private static final long BIKE = 1L;
    private static final long PUSH_UP = 2L;
    private static final long ROW = 3L;

    private static List<LegacyStepCarryOver.ExistingStep> existing() {
        return List.of(
                new LegacyStepCarryOver.ExistingStep(BIKE, BIKE_FIVE),
                new LegacyStepCarryOver.ExistingStep(PUSH_UP, PUSH_UPS),
                new LegacyStepCarryOver.ExistingStep(BIKE, BIKE_TWO));
    }

    @Test
    void anUnchangedListKeepsEveryStepsSettings() {
        assertEquals(List.of(BIKE_FIVE, PUSH_UPS, BIKE_TWO),
                LegacyStepCarryOver.plansFor(existing(), List.of(BIKE, PUSH_UP, BIKE)));
    }

    @Test
    void aReorderMovesTheSettingsWithTheExercise() {
        assertEquals(List.of(PUSH_UPS, BIKE_FIVE, BIKE_TWO),
                LegacyStepCarryOver.plansFor(existing(), List.of(PUSH_UP, BIKE, BIKE)));
    }

    @Test
    void twoStepsOfOneExerciseKeepTheirOwnSettingsInOrder() {
        // Removing the first bike from an older build: the remaining bike is matched to the FIRST
        // unused bike, which is the best an id-only request can say. Pinned so a change is deliberate.
        assertEquals(List.of(PUSH_UPS, BIKE_FIVE),
                LegacyStepCarryOver.plansFor(existing(), List.of(PUSH_UP, BIKE)));
    }

    @Test
    void anAddedExerciseHasNoSettingsAndTakesNoOtherStepsSettings() {
        assertEquals(List.of(BIKE_FIVE, PUSH_UPS, BIKE_TWO, StepPlan.NONE, StepPlan.NONE),
                LegacyStepCarryOver.plansFor(existing(), List.of(BIKE, PUSH_UP, BIKE, ROW, BIKE)));
    }

    @Test
    void aStandardRoutineCarriesNothing() {
        List<LegacyStepCarryOver.ExistingStep> plain = List.of(
                new LegacyStepCarryOver.ExistingStep(BIKE, StepPlan.NONE),
                new LegacyStepCarryOver.ExistingStep(ROW, null));
        assertEquals(List.of(StepPlan.NONE, StepPlan.NONE),
                LegacyStepCarryOver.plansFor(plain, List.of(ROW, BIKE)));
    }

    @Test
    void aBlankNoteIsStoredAsNoNote() {
        assertEquals(null, new StepPlan("open", null, null, "   ").targetNote());
        assertEquals("easy pace", new StepPlan("open", null, null, " easy pace ").targetNote());
    }
}
