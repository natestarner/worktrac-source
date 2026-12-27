package com.worktrac.backend.stats;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.workoutset.SetDistance;
import com.worktrac.backend.workoutset.WorkoutSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

// Runs the SAME cases as frontend/src/utils/formulas.test.js, from the same file:
// shared/record-rules/set-measures-cases.json. That file is the est.-1RM / top-weight rule; this
// test and its JS twin are what stop the server (PRs board, records table, Trends chart, isPR at log
// time) and the client (the celebration, History's and the Log screen's badges, the offline
// fallback) from computing it differently.
//
// Every comparison is EXACT (BigDecimal#compareTo against the case's string). Both sides now compute
// in exact arithmetic, so a tolerance here would only hide the next rounding disagreement -- which
// is precisely what the hand-copied cases this replaces did for the x.x5 ties.
class SetMeasuresTest {

    // Maven runs from backend/, and CI checks out the whole repo, so the shared file is one level up.
    private static final Path CASES = Path.of("..", "shared", "record-rules", "set-measures-cases.json");

    private static JsonNode cases;

    private final EpleyCalculator epley = new EpleyCalculator();
    private final UnitConverter unitConverter = new UnitConverter();
    private final SetMeasures setMeasures = new SetMeasures(epley, unitConverter);

    @BeforeAll
    static void load() throws IOException {
        cases = new ObjectMapper().readTree(Files.readString(CASES));
    }

    @Test
    void theConstantsMatchTheSharedFile() {
        assertThat(EpleyCalculator.EST_1RM_REP_CAP).isEqualTo(cases.get("estRepCap").asInt());
        assertThat(unitConverter.toLb(BigDecimal.ONE, WorkoutSet.UNIT_KG))
                .isEqualByComparingTo(new BigDecimal(cases.get("lbPerKg").asText()));
    }

    @TestFactory
    Stream<DynamicTest> epley() {
        return each("epley", c -> epley.estimate1RM(decimal(c.get("weight")), c.get("reps").asInt()));
    }

    @TestFactory
    Stream<DynamicTest> toLb() {
        return each("toLb", c -> unitConverter.toLb(decimal(c.get("weight")), c.get("unit").asText()));
    }

    @TestFactory
    Stream<DynamicTest> comparableValue() {
        return each("comparableValue", c -> setMeasures.comparableValue(toSet(c.get("set"))));
    }

    @TestFactory
    Stream<DynamicTest> weightLb() {
        return each("weightLb", c -> setMeasures.weightLb(toSet(c.get("set"))));
    }

    // Phase 5's ranking predicates and active time, against the same cases formulas.test.js runs.
    @TestFactory
    Stream<DynamicTest> ranks() {
        List<DynamicTest> tests = new ArrayList<>();
        for (JsonNode c : cases.get("ranks")) {
            tests.add(DynamicTest.dynamicTest("ranks: " + c.get("name").asText(), () -> {
                WorkoutSet set = toSet(c.get("set"));
                JsonNode expected = c.get("expected");
                assertThat(SetMeasures.ranksOnValue(set)).isEqualTo(expected.get("onValue").asBoolean());
                assertThat(SetMeasures.ranksOnWeight(set)).isEqualTo(expected.get("onWeight").asBoolean());
                assertThat(SetMeasures.activeSeconds(set)).isEqualTo(expected.get("activeSeconds").asInt());
                assertThat(SetMeasures.hasNumbers(set)).isEqualTo(expected.get("hasNumbers").asBoolean());
            }));
        }
        assertThat(tests).isNotEmpty();
        return tests.stream();
    }

    @TestFactory
    Stream<DynamicTest> outranks() {
        List<DynamicTest> tests = new ArrayList<>();
        for (JsonNode c : cases.get("outranks")) {
            tests.add(DynamicTest.dynamicTest("outranks: " + c.get("name").asText(), () -> {
                WorkoutSet set = toSet(c.get("set"));
                WorkoutSet best = toSet(c.get("best"));
                assertThat(setMeasures.outranks(set, best)).isEqualTo(c.get("expected").asBoolean());
                if (c.get("expected").asBoolean()) {
                    assertThat(setMeasures.outranks(best, set)).isFalse();
                }
            }));
        }
        assertThat(tests).isNotEmpty();
        return tests.stream();
    }

    @TestFactory
    Stream<DynamicTest> distances() {
        List<DynamicTest> tests = new ArrayList<>();
        for (JsonNode c : cases.get("distances")) {
            tests.add(DynamicTest.dynamicTest("distances: " + c.get("name").asText(), () -> {
                WorkoutSet set = toSet(c.get("set"));
                JsonNode expected = c.get("expected");
                assertThat(SetMeasures.distance(set))
                        .isEqualTo(expected.get("distance").isNull() ? null : Long.valueOf(expected.get("distance").asText()));
                assertThat(SetMeasures.speed(set))
                        .isEqualTo(expected.get("speed").isNull() ? null : Double.valueOf(expected.get("speed").asText()));
            }));
        }
        assertThat(tests).isNotEmpty();
        return tests.stream();
    }

    private Stream<DynamicTest> each(String group, Function<JsonNode, BigDecimal> compute) {
        List<DynamicTest> tests = new ArrayList<>();
        for (JsonNode c : cases.get(group)) {
            tests.add(DynamicTest.dynamicTest(group + ": " + c.get("name").asText(), () ->
                    assertThat(compute.apply(c)).isEqualByComparingTo(new BigDecimal(c.get("expected").asText()))));
        }
        assertThat(tests).as("no '%s' cases in the shared file", group).isNotEmpty();
        return tests.stream();
    }

    // Through the string form, never the double, so 32.52 is 32.52 and not 32.5199999...
    private static BigDecimal decimal(JsonNode number) {
        return new BigDecimal(number.asText());
    }

    private static WorkoutSet toSet(JsonNode set) {
        Integer duration = set.hasNonNull("durationSeconds") ? set.get("durationSeconds").asInt() : null;
        WorkoutSet built = new WorkoutSet(null, null, AssistedMachine.orNull(set), decimal(set.get("weight")), set.get("reps").asInt(),
                duration, set.get("unit").asText(), null, null, null);
        built.recordTimedStep(set.hasNonNull("elapsedSeconds") ? set.get("elapsedSeconds").asInt() : null,
                set.path("clockTimed").asBoolean(false), set.path("weightNotRecorded").asBoolean(false),
                set.path("repsNotRecorded").asBoolean(false));
        built.setWarmup(set.path("warmup").asBoolean(false));
        if (set.hasNonNull("distance")) {
            built.recordDistance(SetDistance.of(decimal(set.get("distance")), set.get("distanceUnit").asText()));
        }
        return built;
    }
}
