package com.worktrac.backend.exercise;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.worktrac.backend.exercise.ExerciseSearch.Text;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

// How the admin report on exercises people added tells one exercise written two ways from two exercises.
class ExerciseSameNameTest {

    @ParameterizedTest
    @CsvSource({
            "Zercher Squat, zercher squats, true",
            "Pull-up, Pullups, true",
            "DB Row, Dumbbell Row, true",
            "Barbell Squat Back, Barbell Back Squat, true",
            "Zercer Squat, Zercher Squat, true",
            "Zecrher Squat, Zercher Squat, true",
            "Zerchet Squat, Zercher Squat, true",
            // A short word one letter apart is another exercise, and so are two different words.
            "T-bar Row, V-bar Row, false",
            "Leg Curl, Leg Press, false",
            "Incline Press, Decline Press, false",
            "Zercer Squad, Zercher Squat, false",
            "Zercher Squat, Zercher Squat Hold, false",
    })
    void oneExerciseWrittenTwoWays(String one, String other, boolean same) {
        assertEquals(same, Text.of(one).isSameNameAs(Text.of(other)));
        assertEquals(same, Text.of(other).isSameNameAs(Text.of(one)));
    }

    @Test
    void aFinishedNameNeedsEveryWordWhole() {
        List<String> library = List.of("Dumbbell Squeeze Press", "Seated Z Press", "Overhead Press");
        assertEquals(List.of("Seated Z Press"),
                ExerciseSearch.withEveryWord(library, "Z Press", name -> name, name -> List.of()));
        assertEquals(List.of(), ExerciseSearch.withEveryWord(library, "Viking Press", name -> name, name -> List.of()));
        // Words that only say how it is done don't count, as in the search.
        assertEquals(List.of("Overhead Press"),
                ExerciseSearch.withEveryWord(library, "Alternating Overhead Press", name -> name, name -> List.of()));
    }
}
