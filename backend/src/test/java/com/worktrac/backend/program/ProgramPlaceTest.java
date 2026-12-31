package com.worktrac.backend.program;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Which new workouts somebody is already past: two weeks, workouts 1 and 2 then 3 and 4, where 9 is new in week 1. */
class ProgramPlaceTest {

    private static final Set<Long> BEFORE = Set.of(1L, 2L, 3L, 4L);
    private final List<ProgramWorkout> workouts =
            List.of(workout(1, 1), workout(2, 1), workout(9, 1), workout(3, 2), workout(4, 2));

    @Test
    @DisplayName("a new workout is behind only once somebody has done or skipped one after it")
    void behindOnlyWhenPassed() {
        assertThat(behind()).isEmpty();
        assertThat(behind(entry("DONE", 1, 2L))).isEmpty();
        assertThat(behind(entry("DONE", 1, 3L))).containsExactly("9 in 1");
        assertThat(behind(entry("SKIPPED", 1, 3L), entry("UNDONE", 1, 3L))).isEmpty();
        // One since taken out of the program says nothing about where they are.
        assertThat(behind(entry("DONE", 1, 77L))).isEmpty();
    }

    @Test
    @DisplayName("each time around already passed counts, and what was jumped over doesn't")
    void lapsAndJumps() {
        assertThat(behind(entry("DONE", 1, 1L), entry("DONE", 2, 4L))).containsExactly("9 in 1", "9 in 2");
        assertThat(behind(goTo(2, 1), entry("DONE", 2, 3L))).containsExactly("9 in 2");
        assertThat(behind(goTo(1, 2), entry("DONE", 1, 3L))).isEmpty();
        // Starting over leaves nothing behind.
        assertThat(behind(entry("DONE", 1, 4L), goTo(1, 1))).isEmpty();
    }

    // ── Where they are once the weeks have other numbers. Four weeks of one workout each, 1 to 4 ──

    private static final ProgramPlace.Layout FOUR = layout(1, 2, 3, 4);

    @Test
    @DisplayName("somebody who jumped to a week stays in it, whatever number an edit gives it")
    void staysInTheWeek() {
        assertThat(kept(layout(2, 3, 4), goTo(1, 3))).isEqualTo("1.2 []");
        assertThat(kept(layout(3, 1, 2, 4), goTo(1, 3))).isEqualTo("1.1 []");
        // Theirs is gone: the one that came after it, or past the last (programPlan.js ends that in the last week).
        assertThat(kept(layout(1, 2, 4), goTo(1, 3))).isEqualTo("1.3 []");
        assertThat(kept(layout(1, 2, 3), goTo(1, 4))).isEqualTo("2.1 []");
        // Every workout of it replaced: still that week.
        assertThat(kept(layout(1, 9, 3, 4), goTo(1, 2))).isEqualTo("1.2 []");
        // They have gone on since, and the week they are in now went to the front.
        assertThat(kept(layout(4, 1, 2, 3), goTo(1, 2), entry("DONE", 1, 2L), entry("DONE", 1, 3L))).isEqualTo("1.1 []");
    }

    @Test
    @DisplayName("what a jump forgot stays forgotten, and what it kept stays kept")
    void whatAJumpForgot() {
        ProgramPlace.Layout swapped = layout(2, 1, 3, 4);
        assertThat(kept(swapped, entry("DONE", 1, 1L), entry("DONE", 1, 3L), goTo(1, 2))).isEqualTo("1.1 [3]");
        // Done again since: nothing to take back.
        assertThat(kept(swapped, entry("DONE", 1, 3L), goTo(1, 2), entry("DONE", 1, 3L))).isEqualTo("1.1 []");
        assertThat(ProgramPlace.keep(FOUR, swapped, List.of(entry("DONE", 1, 1L)))).isNull();
    }

    private static String kept(ProgramPlace.Layout now, ProgramEntry... entries) {
        ProgramPlace.Kept kept = ProgramPlace.keep(FOUR, now, List.of(entries));
        return kept.lap() + "." + kept.week() + " " + kept.forgotten().stream().map(ProgramPlace.Slot::workoutId).toList();
    }

    // The workout each week holds, in order.
    private static ProgramPlace.Layout layout(long... workouts) {
        Map<Long, Integer> weekOf = new HashMap<>();
        for (long workout : workouts) {
            weekOf.put(workout, weekOf.size() + 1);
        }
        return new ProgramPlace.Layout(weekOf, workouts.length, 1);
    }

    private List<String> behind(ProgramEntry... entries) {
        return ProgramPlace.behind(workouts, List.of(entries), BEFORE).stream()
                .map(b -> b.workout().getId() + " in " + b.lap()).toList();
    }

    private static ProgramWorkout workout(long id, int week) {
        ProgramWorkout workout = mock(ProgramWorkout.class);
        when(workout.getId()).thenReturn(id);
        when(workout.getWeek()).thenReturn(week);
        return workout;
    }

    private static ProgramEntry entry(String kind, int lap, Long workoutId) {
        ProgramEntry entry = mock(ProgramEntry.class);
        when(entry.getKind()).thenReturn(kind);
        when(entry.isJump()).thenReturn("GO_TO".equals(kind));
        when(entry.getLap()).thenReturn(lap);
        when(entry.getProgramWorkoutId()).thenReturn(workoutId);
        return entry;
    }

    private static ProgramEntry goTo(int lap, int week) {
        ProgramEntry entry = entry("GO_TO", lap, null);
        when(entry.getWeek()).thenReturn(week);
        return entry;
    }
}
