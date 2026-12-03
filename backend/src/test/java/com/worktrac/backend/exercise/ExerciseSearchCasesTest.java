package com.worktrac.backend.exercise;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * ExerciseSearch is the server's copy of the app's search rule (frontend/src/utils/exerciseSearch.js).
 * Both are checked against shared/exercise-search/cases.json, the client by exerciseSearch.test.js,
 * so the AI connector finds what typing in the app finds.
 */
class ExerciseSearchCasesTest {

    static final Path CASES = Path.of("..", "shared", "exercise-search", "cases.json");

    record Entry(String name, List<String> aliases, boolean library) {
    }

    @TestFactory
    Stream<DynamicTest> theServerFindsWhatTheAppFinds() throws IOException {
        JsonNode shared = new ObjectMapper().readTree(CASES.toFile());
        List<Entry> catalog = new ArrayList<>();
        for (JsonNode e : shared.path("catalog")) {
            List<String> aliases = new ArrayList<>();
            e.path("aliases").forEach(a -> aliases.add(a.asText()));
            catalog.add(new Entry(e.path("name").asText(), aliases, e.path("isGlobal").asBoolean()));
        }
        List<DynamicTest> tests = new ArrayList<>();
        for (JsonNode c : shared.path("search")) {
            String term = c.path("term").asText();
            List<String> expected = new ArrayList<>();
            c.path("expect").forEach(n -> expected.add(n.asText()));
            tests.add(DynamicTest.dynamicTest("search " + quoted(term), () -> assertEquals(expected,
                    ExerciseSearch.search(catalog, term, Entry::name, Entry::aliases, Entry::library).stream()
                            .map(Entry::name).toList())));
        }
        for (JsonNode c : shared.path("filter")) {
            String name = c.path("name").asText();
            String term = c.path("term").asText();
            boolean matches = c.path("matches").asBoolean();
            tests.add(DynamicTest.dynamicTest("filter " + quoted(name) + " by " + quoted(term),
                    () -> assertEquals(matches, ExerciseSearch.matches(name, term))));
        }
        return tests.stream();
    }

    private static String quoted(String s) {
        return "\"" + s.replace(" ", "\\u00a0") + "\"";
    }
}
