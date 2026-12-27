package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseRepository;
import com.worktrac.backend.workoutset.WorkoutSetRepository;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.support.BillingTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Reading an export back in. The anchor test here is the round trip: export one person, import
// into another, export that one, and require the two files to be identical. Everything else in
// this class is a specific rule that round trip alone wouldn't pin down.
@AutoConfigureMockMvc
class CsvImportControllerTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, CsvImportControllerTest.class);
    }

    // Same reasoning as CsvExportControllerTest's: a MutableClock keeps "two sets N seconds apart"
    // exact, and keeps advances inside the 8-hour AUTOCLOSE window.
    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private SubscriptionRepository subscriptionRepository;

    @Autowired
    private MutableClock clock;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private ExerciseRepository exerciseRepository;

    @Autowired
    private WorkoutSetRepository workoutSetRepository;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long personId;

    @BeforeEach
    void setUp() throws Exception {
        String email = "import-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
        personId = registerJson.get("person").get("id").asLong();
        // Importing is a Plus feature. These tests are about the import itself, so the plan is
        // stated out loud rather than left as an assumption the gate would now break.
        BillingTestSupport.makePlus(subscriptionRepository, registerJson.get("account").get("id").asLong());
    }

    // ── The anchor ─────────────────────────────────────────────────────────────────────────────

    @Test
    void exportingOnePersonAndImportingIntoAnotherReproducesTheFileExactly() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        long plank = createDurationExercise("Wall Sit");

        mockMvc.perform(put("/api/people/" + personId + "/exercises/" + bench + "/tags")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("tags", List.of("Push", "Chest")))))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/people/" + personId + "/exercises/" + bench + "/note")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("note", "Elbows tucked"))))
                .andExpect(status().isOk());

        logLiveSet(bench, 135, 8);
        clock.advance(Duration.ofSeconds(90));
        logLiveSet(bench, 135, 8);
        logHold(plank, 0, 65);
        saveSessionNote(bench, "Felt strong");
        // Ended, because an import cannot make a workout still in progress: one comes back finished
        // at its last set (aWorkoutStillGoingComesBackEndedAtItsLastSet).
        clock.advance(Duration.ofMinutes(5));
        endWorkout();

        String source = exportCsv(personId);
        long otherPerson = createPerson("Ethan");

        JsonNode result = commitImport(otherPerson, source);
        assertEquals(3, result.get("setCount").asInt());
        assertEquals(0, result.get("skippedDuplicateCount").asInt());
        assertTrue(result.get("rowErrors").isEmpty(), "a file this app wrote must import without errors");

        String reExported = exportCsv(otherPerson);
        assertEquals(source, reExported,
                "an export, imported and exported again, must be byte-identical -- import is the inverse of export");
    }

    // A timed routine's review saves four facts beside the measure (V145, V148). They travel in the
    // file's last four columns, so the round trip stays exact with them in it.
    @Test
    void aTimedRoutinesSetFactsSurviveTheRoundTrip() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        long wallSit = createDurationExercise("Wall Sit");

        logReviewSet(Map.of("exerciseId", bench, "weight", 0, "reps", 10,
                "elapsedSeconds", 42, "weightNotRecorded", true));
        clock.advance(Duration.ofSeconds(60));
        logReviewSet(Map.of("exerciseId", bench, "weight", 95, "reps", 0, "repsNotRecorded", true));
        clock.advance(Duration.ofSeconds(60));
        logReviewSet(Map.of("exerciseId", wallSit, "weight", 0, "reps", 0, "durationSeconds", 30,
                "clockTimed", true));
        endWorkout();

        String source = exportCsv(personId);
        String[] lines = source.split("\n");
        assertTrue(lines[0].trim().endsWith(",Time Taken (sec),Clock Timed,Weight Not Recorded,Reps Not Recorded,Session End,Distance,Distance Unit,Warm-up,Time Zone"),
                lines[0]);
        // Each row's four facts, then the workout's end, and a distance, a warm-up mark and a time zone none of them has.
        assertTrue(lines[1].trim().matches(".*,42,,Yes,,[^,]+,,,,$"), "time taken + weight not recorded: " + lines[1]);
        assertTrue(lines[2].trim().matches(".*,,,,Yes,[^,]+,,,,$"), "reps not recorded: " + lines[2]);
        assertTrue(lines[3].trim().matches(".*,,Yes,,,[^,]+,,,,$"), "a Countdown's hold: " + lines[3]);

        long otherPerson = createPerson("Ethan");
        JsonNode result = commitImport(otherPerson, source);
        assertEquals(3, result.get("setCount").asInt());
        assertTrue(result.get("rowErrors").isEmpty(), result.toString());
        assertEquals(source, exportCsv(otherPerson),
                "the timed set facts must come back exactly as they were exported");
    }

    @Test
    void aTimedFactTheSetCannotCarryIsDroppedNotRefused() throws Exception {
        // A weight "not recorded" on a 135 lb set, a clock on a rep set and a time on a hold say
        // nothing true about those sets: the set imports, without them (WorkoutSet#recordTimedStep).
        String csv = """
                Exercise,Date,Time,Weight,Reps,Duration (sec),Time Taken (sec),Clock Timed,Weight Not Recorded,Reps Not Recorded
                Barbell Bench Press,2026-08-20,09:00:00,135,8,,,Yes,Yes,Yes
                Wall Sit,2026-08-20,09:05:00,0,,45,30,,,
                """;
        JsonNode result = commitImport(personId, csv);
        assertEquals(2, result.get("setCount").asInt());
        assertTrue(result.get("rowErrors").isEmpty(), result.toString());
        String[] lines = exportCsv(personId).split("\n");
        for (int i = 1; i < lines.length; i++) {
            assertTrue(lines[i].trim().matches(".*,,,,,[^,]+,,,,$"), "no fact the set can't carry: " + lines[i]);
        }
    }

    // ── Duplicates ─────────────────────────────────────────────────────────────────────────────

    @Test
    void reimportingTheSameFileIntoTheSamePersonAddsNothing() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        logLiveSet(bench, 135, 8);
        clock.advance(Duration.ofSeconds(60));
        logLiveSet(bench, 145, 6);

        String csv = exportCsv(personId);
        JsonNode result = commitImport(personId, csv);

        assertEquals(0, result.get("setCount").asInt(), "every row is already there");
        assertEquals(2, result.get("skippedDuplicateCount").asInt());
        assertTrue(result.get("batchId").isNull(),
                "a commit that creates nothing must not leave a phantom entry in the import history");
        assertEquals(csv, exportCsv(personId), "the person's data is untouched");
    }

    @Test
    void aDeletedSetComesBackAndJoinsTheWorkoutItCameFrom() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        logLiveSet(bench, 135, 8);
        clock.advance(Duration.ofSeconds(60));
        JsonNode second = logLiveSet(bench, 145, 6);
        String csv = exportCsv(personId);

        long setId = second.get("set").get("id").asLong();
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .delete("/api/sets/" + setId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        JsonNode result = commitImport(personId, csv);
        assertEquals(1, result.get("setCount").asInt(), "only the deleted row comes back");
        assertEquals(1, result.get("skippedDuplicateCount").asInt());
        assertEquals(1, historySessions().size(), "still one workout, not two");
        assertEquals(csv, exportCsv(personId), "the file is restored exactly");
    }

    @Test
    void twoIdenticalSetsSharingATimestampAreCountedNotCollapsed() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        // Both sets land on the same clock tick, so they are indistinguishable by identity alone.
        logLiveSet(bench, 135, 8);
        logLiveSet(bench, 135, 8);
        String csv = exportCsv(personId);

        long otherPerson = createPerson("Ethan");
        // Import once: both rows are new.
        assertEquals(2, commitImport(otherPerson, csv).get("setCount").asInt());
        // Import again: both are now present, and neither is added a second time.
        JsonNode second = commitImport(otherPerson, csv);
        assertEquals(0, second.get("setCount").asInt());
        assertEquals(2, second.get("skippedDuplicateCount").asInt(),
                "duplicate matching counts occurrences -- one existing row must not mask two incoming ones");
    }

    // ── The column contract ────────────────────────────────────────────────────────────────────

    @Test
    void aThreeColumnSpreadsheetImportsWithEveryDefaultReported() throws Exception {
        String csv = """
                Exercise,Date,Reps
                Barbell Bench Press,2026-08-20,8
                Barbell Bench Press,2026-08-20,8
                Pull-up,2026-08-21,6
                """;

        JsonNode result = commitImport(personId, csv);
        assertEquals(3, result.get("setCount").asInt());
        assertEquals(2, result.get("sessionCount").asInt(), "one workout per date");

        List<String> defaults = stringList(result.get("appliedDefaults"));
        assertTrue(defaults.stream().anyMatch(d -> d.contains("No times in this file")), defaults.toString());
        assertTrue(defaults.stream().anyMatch(d -> d.contains("No weights")), defaults.toString());
        assertTrue(defaults.stream().anyMatch(d -> d.contains("No units, so weights are read in lb")), defaults.toString());
        assertTrue(defaults.stream().anyMatch(d -> d.contains("one workout per day")), defaults.toString());
        assertTrue(defaults.stream().anyMatch(d -> d.contains("marked as logged later")), defaults.toString());

        String[] lines = exportCsv(personId).split("\n");
        assertEquals(4, lines.length, "header plus three sets");
        // Noon, not midnight: History renders in local time, and a UTC-midnight set would show up
        // on the previous day for anyone west of Greenwich.
        assertTrue(lines[1].startsWith("2026-08-20,12:00:00,"), lines[1]);
        assertTrue(lines[1].contains(",0.00,lb,8,"), "absent weight is bodyweight in the account's unit: " + lines[1]);
        assertTrue(lines[1].contains(",Logged Later,"), "no Session Type column means logged later: " + lines[1]);
        assertTrue(lines[2].startsWith("2026-08-20,12:00:01,"),
                "rows sharing a defaulted day stay in file order: " + lines[2]);
    }

    @Test
    void eachRequiredColumnIsNamedWhenItIsMissing() throws Exception {
        assertImportRejected("Date,Reps\n2026-08-20,8\n", "Exercise");
        assertImportRejected("Exercise,Reps\nBench,8\n", "Date");
        assertImportRejected("Exercise,Date\nBench,2026-08-20\n", "Reps or Duration");
    }

    @Test
    void aDuplicatedHeaderIsRefusedRatherThanGuessed() throws Exception {
        assertImportRejected("Exercise,Date,Reps,Reps\nBench,2026-08-20,8,9\n", "two columns called");
    }

    @Test
    void aBlankCellTakesTheSameDefaultAsAMissingColumn() throws Exception {
        String csv = """
                Exercise,Date,Time,Weight,Unit,Reps
                Barbell Bench Press,2026-08-20,,,,8
                """;
        JsonNode result = commitImport(personId, csv);
        assertEquals(1, result.get("setCount").asInt());
        assertTrue(result.get("rowErrors").isEmpty(), "a blank optional cell is not an error: " + result.get("rowErrors"));

        String row = exportCsv(personId).split("\n")[1];
        assertTrue(row.startsWith("2026-08-20,12:00:00,"), row);
        assertTrue(row.contains(",0.00,lb,8,"), row);
    }

    // ── Row-level rejection ────────────────────────────────────────────────────────────────────

    @Test
    void badRowsAreReportedByLineAndTheGoodOnesStillImport() throws Exception {
        String csv = """
                Exercise,Date,Weight,Unit,Reps,Duration (sec)
                Barbell Bench Press,2026-08-20,135,lb,8,
                Barbell Bench Press,not-a-date,135,lb,8,
                Barbell Bench Press,2026-08-20,135,stone,8,
                Barbell Bench Press,2026-08-20,135,lb,8,30
                Barbell Bench Press,2026-08-20,-5,lb,8,
                Barbell Bench Press,2026-08-20,135,lb,,
                """;

        JsonNode result = commitImport(personId, csv);
        assertEquals(1, result.get("setCount").asInt(), "only the first row is usable");

        JsonNode errors = result.get("rowErrors");
        assertEquals(5, errors.size());
        assertEquals(3, errors.get(0).get("line").asInt(), "line numbers count the header, like a spreadsheet does");
        assertTrue(errors.get(0).get("message").asText().contains("date"), errors.get(0).toString());
        assertTrue(errors.get(1).get("message").asText().contains("lb or kg"), errors.get(1).toString());
        assertTrue(errors.get(2).get("message").asText().contains("both reps and a duration"), errors.get(2).toString());
        assertTrue(errors.get(3).get("message").asText().contains("negative"), errors.get(3).toString());
        assertTrue(errors.get(4).get("message").asText().contains("neither reps nor a duration"), errors.get(4).toString());
    }

    @Test
    void anExerciseRecordedBothWaysInOneFileIsRefusedRatherThanGuessed() throws Exception {
        String csv = """
                Exercise,Date,Reps,Duration (sec)
                Plank,2026-08-20,,60
                Plank,2026-08-20,10,
                """;
        JsonNode result = commitImport(personId, csv);
        assertEquals(0, result.get("setCount").asInt());
        assertTrue(result.get("rowErrors").get(0).get("message").asText()
                .contains("both reps and durations"), result.get("rowErrors").toString());
    }

    @Test
    void aFileThatContradictsHowAnExerciseIsAlreadyTrackedIsRefused() throws Exception {
        createDurationExercise("Wall Sit");
        String csv = """
                Exercise,Date,Reps
                Wall Sit,2026-08-20,10
                """;
        JsonNode result = commitImport(personId, csv);
        assertEquals(0, result.get("setCount").asInt());
        assertTrue(result.get("rowErrors").get(0).get("message").asText()
                .contains("already tracked in seconds"), result.get("rowErrors").toString());
    }

    // ── Values a naive importer would lose ─────────────────────────────────────────────────────

    @Test
    void restSecondsAndAPerRowUnitSurviveTheRoundTrip() throws Exception {
        String csv = """
                Exercise,Date,Time,Session Start,Session Type,Weight,Unit,Reps,Rest (sec)
                Barbell Bench Press,2026-08-20,09:00:00,2026-08-20 09:00:00,Live,60,kg,8,
                Barbell Bench Press,2026-08-20,09:02:30,2026-08-20 09:00:00,Live,60,kg,8,150
                """;
        JsonNode result = commitImport(personId, csv);
        assertEquals(2, result.get("setCount").asInt());

        String[] lines = exportCsv(personId).split("\n");
        // Rest is restored verbatim, not recomputed: it records what actually happened.
        assertTrue(lines[1].endsWith(",kg,8,,,76.0,Chest,Shoulders; Triceps,,,,,2026-08-20 09:02:30,,,,"), lines[1]);
        assertTrue(lines[2].contains(",kg,8,,150,"), "rest_seconds is restored as recorded: " + lines[2]);
        // kg survives on an account whose default is lb.
        assertTrue(lines[1].contains(",kg,"), lines[1]);
        assertTrue(lines[1].contains(",Live,"), "Session Type round-trips: " + lines[1]);
    }

    // A workout's end is its own, not its last set's time: a corrected end, or a past workout typed in
    // days later (its sets carry the time they were typed). Session End carries it across.
    @Test
    void aWorkoutsOwnEndSurvivesTheRoundTrip() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        long session = objectMapper.readTree(mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("startedAt", "2026-08-20T18:00:00Z"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("id").asLong();
        mockMvc.perform(post("/api/sessions/" + session + "/sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("exerciseId", bench, "weight", 135, "reps", 8))))
                .andExpect(status().isOk());
        mockMvc.perform(patch("/api/sessions/" + session)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", "2026-08-20T19:10:00Z"))))
                .andExpect(status().isOk());

        String source = exportCsv(personId);
        assertTrue(source.split("\n")[1].trim().endsWith(",2026-08-20 19:10:00,,,,"), source);

        long otherPerson = createPerson("Ethan");
        commitImport(otherPerson, source);
        assertEquals(source, exportCsv(otherPerson), "the end comes back as it was, not as the set's time");
    }

    // An import cannot make a workout still in progress, so one exported mid-workout (Session End
    // blank) comes back finished at its last set, as every file without the column always has.
    @Test
    void aWorkoutStillGoingComesBackEndedAtItsLastSet() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        logLiveSet(bench, 135, 8);
        clock.advance(Duration.ofSeconds(90));
        logLiveSet(bench, 145, 6);

        String source = exportCsv(personId);
        String[] lines = source.split("\n");
        assertTrue(lines[2].trim().endsWith(",,,,,"), "blank while it is still going: " + lines[2]);

        long otherPerson = createPerson("Ethan");
        commitImport(otherPerson, source);
        String[] imported = exportCsv(otherPerson).split("\n");
        String lastSetTime = imported[2].substring(0, imported[2].indexOf(',', imported[2].indexOf(',') + 1))
                .replace(',', ' ');
        assertTrue(imported[2].trim().endsWith("," + lastSetTime + ",,,,"), "ended at its last set: " + imported[2]);
    }

    @Test
    void anImportedWorkoutNeverBecomesTheLiveSession() throws Exception {
        commitImport(personId, """
                Exercise,Date,Reps
                Barbell Bench Press,2019-03-04,8
                """);

        mockMvc.perform(get("/api/people/" + personId + "/sessions/live")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        // And a set logged now opens a fresh workout rather than landing in the 2019 one.
        long bench = createExercise("Barbell Bench Press");
        logLiveSet(bench, 135, 8);
        assertEquals(2, historySessions().size(),
                "the imported workout is closed, so today's set starts its own session");
    }

    @Test
    void sessionStartGroupsTwoWorkoutsOnOneDaySeparately() throws Exception {
        String csv = """
                Exercise,Date,Time,Session Start,Reps
                Barbell Bench Press,2026-08-20,09:00:00,2026-08-20 09:00:00,8
                Pull-up,2026-08-20,17:30:00,2026-08-20 17:30:00,6
                """;
        assertEquals(2, commitImport(personId, csv).get("sessionCount").asInt());
        assertEquals(2, historySessions().size());
    }

    @Test
    void withoutSessionStartEverythingOnADateIsOneWorkout() throws Exception {
        String csv = """
                Exercise,Date,Time,Reps
                Barbell Bench Press,2026-08-20,09:00:00,8
                Pull-up,2026-08-20,17:30:00,6
                Pull-up,2026-08-21,08:00:00,6
                """;
        assertEquals(2, commitImport(personId, csv).get("sessionCount").asInt());
        assertEquals(2, historySessions().size());
    }

    @Test
    void spreadsheetFlavouredDatesAndTimesParseToTheSameInstants() throws Exception {
        String csv = """
                Exercise,Date,Time,Reps
                Barbell Bench Press,8/20/2026,9:14:32 AM,8
                """;
        assertEquals(1, commitImport(personId, csv).get("setCount").asInt());
        assertTrue(exportCsv(personId).split("\n")[1].startsWith("2026-08-20,09:14:32,"),
                "an Excel round trip must not shift the instant");
    }

    // Regression: our own export always zero-pads the hour (CsvExportService's TIME_FMT is
    // "HH:mm:ss"), but a spreadsheet round trip commonly hands it back without the leading zero
    // while keeping minutes/seconds padded -- e.g. "1:50:18" rather than "01:50:18". These rows
    // used to be flatly rejected as "Couldn't read the time".
    @Test
    void aNonZeroPaddedTwentyFourHourTimeStillParses() throws Exception {
        String csv = """
                Exercise,Date,Time,Reps
                Barbell Bench Press,8/20/2026,1:50:18,8
                """;
        assertEquals(1, commitImport(personId, csv).get("setCount").asInt());
        assertTrue(exportCsv(personId).split("\n")[1].startsWith("2026-08-20,01:50:18,"),
                "a bare, non-zero-padded hour must still resolve to the right instant");
    }

    @Test
    void aFileWithABomAndCrlfStillReads() throws Exception {
        String csv = "﻿Exercise,Date,Reps\r\nBarbell Bench Press,2026-08-20,8\r\n";
        JsonNode result = commitImport(personId, csv);
        assertEquals(1, result.get("setCount").asInt(),
                "a BOM would otherwise become part of the first heading's name");
    }

    // ── Personalization ────────────────────────────────────────────────────────────────────────

    @Test
    void personalizationIsAddedWhereAbsentAndNeverOverwritten() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        mockMvc.perform(put("/api/people/" + personId + "/exercises/" + bench + "/note")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("note", "Mine, written later"))))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/people/" + personId + "/exercises/" + bench + "/tags")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("tags", List.of("Push")))))
                .andExpect(status().isOk());

        String csv = """
                Exercise,Date,Reps,Favorite,Exercise Note,Tags
                Barbell Bench Press,2026-08-20,8,Yes,From the file,Chest; Upper
                Pull-up,2026-08-20,6,No,Grip wide,Back
                """;
        JsonNode result = commitImport(personId, csv);

        assertEquals(1, result.get("notesApplied").asInt(), "only the exercise with no note gets one");
        assertEquals(1, result.get("notesSkipped").asInt(), "the existing note is left alone");
        assertEquals(1, result.get("favoritesApplied").asInt());
        assertEquals(3, result.get("tagsApplied").asInt(), "Chest and Upper on bench, Back on pull-up");

        JsonNode benchRow = personExercise(bench);
        assertEquals("Mine, written later", benchRow.get("note").asText(), "the person's own note wins");
        List<String> tags = stringList(benchRow.get("tags"), "name");
        assertTrue(tags.contains("Push"), "a tag the file didn't mention is never removed: " + tags);
        assertTrue(tags.contains("Chest") && tags.contains("Upper"), "the file's tags are added: " + tags);
    }

    @Test
    void aTagAlreadyInTheVocabularyIsReusedCaseInsensitively() throws Exception {
        long bench = createExercise("Barbell Bench Press");
        mockMvc.perform(put("/api/people/" + personId + "/exercises/" + bench + "/tags")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("tags", List.of("Chest")))))
                .andExpect(status().isOk());

        JsonNode result = commitImport(personId, """
                Exercise,Date,Reps,Tags
                Pull-up,2026-08-20,6,chest; Back
                """);

        List<String> newTags = stringList(result.get("newTagNames"));
        assertEquals(List.of("Back"), newTags, "\"chest\" already exists, so only Back is new to the account");

        String tagsResponse = mockMvc.perform(get("/api/tags").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long chestCount = stringList(objectMapper.readTree(tagsResponse), "name").stream()
                .filter(n -> n.equalsIgnoreCase("chest")).count();
        assertEquals(1, chestCount, "no near-duplicate \"chest\" beside \"Chest\"");
    }

    @Test
    void aSessionNoteIsWrittenOnceAndNeverOverTheTop() throws Exception {
        String csv = """
                Exercise,Date,Session Start,Reps,Session Note
                Barbell Bench Press,2026-08-20,2026-08-20 09:00:00,8,From the file
                """;
        assertEquals(1, commitImport(personId, csv).get("sessionNotesApplied").asInt());
        assertTrue(exportCsv(personId).contains("From the file"));

        // Re-importing a file whose sets are all duplicates must not touch the note either.
        JsonNode second = commitImport(personId, csv);
        assertEquals(0, second.get("sessionNotesApplied").asInt());
    }

    // ── Ownership ──────────────────────────────────────────────────────────────────────────────

    @Test
    void importingIntoAnotherAccountsPersonIsANotFound() throws Exception {
        String otherEmail = "import-other-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, otherEmail, "Stranger");
        long strangerPerson = other.get("person").get("id").asLong();

        mockMvc.perform(post("/api/people/" + strangerPerson + "/import")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                Map.of("csv", "Exercise,Date,Reps\nBench,2026-08-20,8\n", "filename", "x.csv"))))
                .andExpect(status().isNotFound());

        // And nothing was written to them.
        String strangerToken = other.get("token").asText();
        String history = mockMvc.perform(get("/api/people/" + strangerPerson + "/history")
                        .header("Authorization", "Bearer " + strangerToken))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertTrue(objectMapper.readTree(history).isEmpty(), "a refused import must not have written anything");
    }

    // ── Helpers ────────────────────────────────────────────────────────────────────────────────

    private JsonNode commitImport(long targetPersonId, String csv) throws Exception {
        String response = mockMvc.perform(post("/api/people/" + targetPersonId + "/import")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("csv", csv, "filename", "workouts.csv"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private void assertImportRejected(String csv, String expectedFragment) throws Exception {
        String response = mockMvc.perform(post("/api/people/" + personId + "/import/preview")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("csv", csv, "filename", "x.csv"))))
                .andExpect(status().isBadRequest())
                .andReturn().getResponse().getContentAsString();
        assertTrue(response.contains(expectedFragment),
                "expected the message to name \"" + expectedFragment + "\", was: " + response);
    }

    private String exportCsv(long targetPersonId) throws Exception {
        return mockMvc.perform(get("/api/people/" + targetPersonId + "/export.csv")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    private JsonNode historySessions() throws Exception {
        String response = mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private JsonNode personExercise(long exerciseId) throws Exception {
        String response = mockMvc.perform(get("/api/people/" + personId + "/exercises")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        for (JsonNode row : objectMapper.readTree(response)) {
            if (row.get("id").asLong() == exerciseId) {
                return row;
            }
        }
        throw new AssertionError("exercise " + exerciseId + " is not in the person's list");
    }

    private List<String> stringList(JsonNode array) {
        return java.util.stream.StreamSupport.stream(array.spliterator(), false).map(JsonNode::asText).toList();
    }

    private List<String> stringList(JsonNode array, String field) {
        return java.util.stream.StreamSupport.stream(array.spliterator(), false)
                .map(n -> n.get(field).asText()).toList();
    }

    private long createPerson(String name) throws Exception {
        String response = mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private long createExercise(String name) throws Exception {
        String response = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private long createDurationExercise(String name) throws Exception {
        String response = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "trackingType", "duration"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private JsonNode logLiveSet(long exerciseId, double weight, int reps) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps));
        String response = mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private void endWorkout() throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/sessions/live/end")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().is2xxSuccessful());
    }

    private void logReviewSet(Map<String, Object> body) throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk());
    }

    private void logHold(long exerciseId, double weight, int seconds) throws Exception {
        String body = objectMapper.writeValueAsString(
                Map.of("exerciseId", exerciseId, "weight", weight, "reps", 0, "durationSeconds", seconds));
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk());
    }

    private void saveSessionNote(long exerciseId, String note) throws Exception {
        mockMvc.perform(put("/api/people/" + personId + "/live-exercise-notes")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "note", note))))
                .andExpect(status().isOk());
    }

    @Test
    void anEmptyFileIsRefusedWithSomethingReadable() throws Exception {
        assertImportRejected("", "empty");
    }

    // ── Muscles worked ─────────────────────────────────────────────────────────────────────────

    // The case the columns exist for: a household's own exercise, described by the person who made
    // it, carried to a household that has never seen it. Without the columns the file loses the
    // description, and the round trip into a new account stops being byte-identical.
    @Test
    void aCustomExercisesMusclesTravelToAnotherHousehold() throws Exception {
        long zorpPress = createExerciseWithMuscles("Zorp Press", List.of("shoulders", "chest"), List.of("triceps"));
        long bench = createExercise("Barbell Bench Press");
        logLiveSet(zorpPress, 70, 10);
        clock.advance(Duration.ofSeconds(90));
        logLiveSet(bench, 135, 8);
        endWorkout();

        String source = exportCsv(personId);
        assertTrue(source.contains("Primary Muscles,Secondary Muscles"), "the two columns are in the header");
        assertTrue(source.contains(",Shoulders; Chest,Triceps"),
                "a custom exercise exports its muscles by name, in the vocabulary's order: " + source);
        assertTrue(source.contains(",Chest,Shoulders; Triceps"), "so does a library one: " + source);

        String email = "import-other-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        String otherToken = other.get("token").asText();
        long otherPerson = other.get("person").get("id").asLong();
        BillingTestSupport.makePlus(subscriptionRepository, other.get("account").get("id").asLong());

        String previousToken = token;
        token = otherToken;
        try {
            JsonNode result = commitImport(otherPerson, source);
            assertEquals(List.of("Zorp Press"), stringList(result.get("newExerciseNames")));

            JsonNode created = catalogRow("Zorp Press");
            assertEquals(false, created.get("isGlobal").asBoolean());
            assertEquals(List.of("shoulders", "chest"), stringList(created.get("primaryMuscles")));
            assertEquals(List.of("triceps"), stringList(created.get("secondaryMuscles")));

            assertEquals(source, exportCsv(otherPerson),
                    "the round trip still holds across households, muscles and all");
        } finally {
            token = previousToken;
        }
    }

    // An import writes muscles onto an exercise it CREATES, never onto one that already exists --
    // the rule an ordinary create follows. The library describes its own; a household's are edited
    // in Customize by whoever may, and an old file is not that person.
    @Test
    void anExistingExerciseKeepsItsOwnMuscles() throws Exception {
        createExercise("Zorp Press");
        String csv = "Date,Exercise,Reps,Primary Muscles,Secondary Muscles\n"
                + "2026-06-01,Zorp Press,10,Quads,Calves\n"
                + "2026-06-01,Barbell Bench Press,8,Quads,Calves\n";

        JsonNode result = commitImport(personId, csv);
        assertEquals(2, result.get("setCount").asInt());
        assertTrue(result.get("rowErrors").isEmpty());

        assertEquals(List.of(), stringList(catalogRow("Zorp Press").get("primaryMuscles")),
                "a household exercise nobody described stays undescribed");
        assertEquals(List.of("chest"), stringList(catalogRow("Barbell Bench Press").get("primaryMuscles")),
                "a library exercise keeps the app's description");
    }

    // When the library has a name the household also made, imported sets join the household's own, where
    // the rest of that lift's History is. The library row is the older one here, so its id sorts first.
    @Test
    void aNameTheLibraryAlsoHasImportsOntoTheHouseholdsOwn() throws Exception {
        Exercise library = exerciseRepository.save(new Exercise(null, "Zorp Library Row"));
        long mine = createExercise("Zorp Twin Row");
        library.setName("Zorp Twin Row");
        exerciseRepository.save(library);

        JsonNode result = commitImport(personId, "Date,Exercise,Reps\n2026-06-01,Zorp Twin Row,10\n");

        assertEquals(1, result.get("setCount").asInt(), result.toString());
        assertTrue(workoutSetRepository.existsByExercise_IdAndPerson_IdNot(mine, -1L), "the set is on their own");
    }

    // A spreadsheet kept by hand: names or codes, any case. A word that is no muscle is dropped,
    // never a reason to refuse the row -- the set is what the row is for.
    @Test
    void musclesAreReadByNameOrCodeAndUnknownWordsAreDropped() throws Exception {
        String csv = "Date,Exercise,Reps,Primary Muscles,Secondary Muscles\n"
                + "2026-06-01,Prowler Drive,12,quads; GLUTES; Wings,Calves; Quads\n"
                + "2026-06-01,Prowler Drive,12,,\n";

        JsonNode result = commitImport(personId, csv);
        assertEquals(2, result.get("setCount").asInt(), result.toString());
        assertTrue(result.get("rowErrors").isEmpty(), "an unknown muscle never costs a set");

        JsonNode prowler = catalogRow("Prowler Drive");
        assertEquals(java.util.Set.of("quads", "glutes"), new java.util.HashSet<>(stringList(prowler.get("primaryMuscles"))));
        assertEquals(List.of("calves"), stringList(prowler.get("secondaryMuscles")),
                "a muscle named as both stays a main one");
    }

    private long createExerciseWithMuscles(String name, List<String> primary, List<String> secondary) throws Exception {
        String response = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                Map.of("name", name, "primaryMuscles", primary, "secondaryMuscles", secondary))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    // The account's catalogue row by name, own exercises before library ones (the order the
    // catalogue's own duplicate rule uses).
    private JsonNode catalogRow(String name) throws Exception {
        String response = mockMvc.perform(get("/api/exercises")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode match = null;
        for (JsonNode row : objectMapper.readTree(response)) {
            if (row.get("name").asText().equalsIgnoreCase(name)
                    && (match == null || (match.get("isGlobal").asBoolean() && !row.get("isGlobal").asBoolean()))) {
                match = row;
            }
        }
        if (match == null) {
            throw new AssertionError("no exercise named " + name + " in the catalogue");
        }
        return match;
    }
}
