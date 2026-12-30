package com.worktrac.backend.program;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Programs (V215 to V219), through the real endpoints: what a save keeps, who sees and may change one, what
 * starting does to the household and to the program before it, and that nothing somebody did is refused.
 *
 * <p>Nate owns a household with Sam, who has their own login; Fran's is another household.
 */
@AutoConfigureMockMvc
class ProgramTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ProgramTest.class);
        registry.add("app.quota.programs-per-person", () -> 3);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String nate;
    private String sam;
    private String fran;
    private String nateEmail;
    private long natePersonId;
    private long samPersonId;
    private long franPersonId;
    private long legs;
    private long push;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        nateEmail = "programs-nate-" + suffix + "@example.com";
        String samEmail = "programs-sam-" + suffix + "@example.com";
        String franEmail = "programs-fran-" + suffix + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, nateEmail, "Nate");
        nate = registered.get("token").asText();
        natePersonId = registered.get("person").get("id").asLong();
        samPersonId = json(send(HttpMethod.POST, nate, "/api/people", Map.of("name", "Sam"))).get("id").asLong();
        testSupport("/api/auth/test/billing-plan", "email", nateEmail, "plan", "PLUS");
        testSupport("/api/auth/test/member", "ownerEmail", nateEmail, "personName", "Sam", "memberEmail", samEmail,
                "password", "password123");
        sam = json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", samEmail, "password", "password123")))))
                .get("token").asText();
        JsonNode other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, franEmail, "Fran");
        fran = other.get("token").asText();
        franPersonId = other.get("person").get("id").asLong();
        legs = routine(nate, natePersonId, "Legs");
        push = routine(nate, natePersonId, "Push");
    }

    // ── Making one ──────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a saved program comes back week by week, and its routines are still the person's own")
    void savesAndReads() throws Exception {
        JsonNode made = ok(send(HttpMethod.POST, nate, programs(natePersonId),
                program(" Strong at Home ", 3, row(1, legs), row(1, push), row(2, legs))));

        assertThat(made.get("name").asText()).isEqualTo("Strong at Home");
        assertThat(made.get("timesAround").asInt()).isEqualTo(3);
        assertThat(texts(made.get("workouts"), "name")).containsExactly("Legs", "Push", "Legs");
        assertThat(texts(made.get("workouts"), "week")).containsExactly("1", "1", "2");
        assertThat(made.get("mine").isNull()).isTrue();

        assertThat(texts(list(nate, natePersonId), "name")).containsExactly("Strong at Home");
        // Its routines are still the person's own.
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");
    }

    @Test
    @DisplayName("a workout keeps its id through moving and renaming, and a week left empty closes up")
    void keepsWorkoutIds() throws Exception {
        JsonNode made = ok(send(HttpMethod.POST, nate, programs(natePersonId),
                program("Plan", 1, row(1, legs), row(2, push), row(3, legs))));
        long first = made.get("workouts").get(0).get("id").asLong();
        long last = made.get("workouts").get(2).get("id").asLong();

        JsonNode saved = ok(send(HttpMethod.PUT, nate, program(natePersonId, made), program("Plan", 1,
                row(1, legs, last), row(1, push), row(3, legs, first))));

        assertThat(texts(saved.get("workouts"), "week")).containsExactly("1", "1", "2");
        assertThat(saved.get("workouts").get(0).get("id").asLong()).isEqualTo(last);
        assertThat(saved.get("workouts").get(2).get("id").asLong()).isEqualTo(first);
        assertThat(saved.get("version").asInt()).isEqualTo(2);
        // The same again is not a new version.
        JsonNode again = ok(send(HttpMethod.PUT, nate, program(natePersonId, made), program("Plan", 1,
                row(1, legs, last), row(1, push, saved.get("workouts").get(1).get("id").asLong()), row(2, legs, first))));
        assertThat(again.get("version").asInt()).isEqualTo(2);
    }

    @Test
    @DisplayName("another household's routine or program is not found, and another person's in the household isn't listed")
    void keepsPeopleApart() throws Exception {
        long frans = routine(fran, franPersonId, "Fran's");
        send(HttpMethod.POST, nate, programs(natePersonId), program("Plan", 1, row(1, frans))).andExpect(status().isNotFound());
        JsonNode made = make("Plan");
        assertThat(list(nate, samPersonId)).isEmpty();
        send(HttpMethod.POST, nate, program(samPersonId, made) + "/start", Map.of()).andExpect(status().isNotFound());
        send(HttpMethod.POST, fran, program(franPersonId, made) + "/start", Map.of()).andExpect(status().isNotFound());
        send(HttpMethod.GET, fran, programs(natePersonId), null).andExpect(status().isNotFound());
        send(HttpMethod.POST, sam, program(natePersonId, made) + "/start", Map.of()).andExpect(status().isForbidden());
    }

    // Nate, 2026-12-30: programs are for everybody in 2.6, and free (the plan they approved on 2026-12-27).
    @Test
    @DisplayName("a household on Free, with nothing switched on for it, is told it has programs, and can make and start one")
    void everyHouseholdHasThem() throws Exception {
        assertThat(ok(send(HttpMethod.GET, fran, "/api/auth/me", null)).get("account").get("earlyAccess").toString())
                .contains("\"programs\"");
        long routine = routine(fran, franPersonId, "Legs");
        JsonNode made = ok(send(HttpMethod.POST, fran, programs(franPersonId), program("Plan", 1, row(1, routine))));
        ok(send(HttpMethod.POST, fran, program(franPersonId, made) + "/start", Map.of()));
    }

    @Test
    @DisplayName("what a program can't be is refused: no workouts, too many weeks or too many programs")
    void refusals() throws Exception {
        send(HttpMethod.POST, nate, programs(natePersonId), program("Plan", 1)).andExpect(status().isBadRequest());
        send(HttpMethod.POST, nate, programs(natePersonId), program("Plan", 1, row(53, legs))).andExpect(status().isBadRequest());
        for (int i = 0; i < 3; i++) {
            make("Plan " + i);
        }
        send(HttpMethod.POST, nate, programs(natePersonId), program("Plan", 1, row(1, legs))).andExpect(status().isForbidden());
        assertThat(list(nate, natePersonId)).hasSize(3);
    }

    // ── A routine in a program ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a routine in programs can't be deleted, finished ones too, and the refusal names every one")
    void routineInUse() throws Exception {
        JsonNode home = make("Strong at Home");
        JsonNode gym = ok(send(HttpMethod.POST, nate, programs(natePersonId), program("At the Gym", 1, row(1, legs), row(2, legs))));
        assertThat(refusedDelete(nate, natePersonId, legs)).isEqualTo("This routine is in the program \"At the Gym\" and "
                + "the program \"Strong at Home\". Take it out of those programs first.");

        start(nate, natePersonId, home, Map.of());
        done(nate, natePersonId, home, 0);
        done(nate, natePersonId, home, 1);
        send(HttpMethod.DELETE, nate, program(natePersonId, gym), null).andExpect(status().isNoContent());
        assertThat(refusedDelete(nate, natePersonId, legs))
                .isEqualTo("This routine is in the program \"Strong at Home\". Take it out of that program first.");

        // What it says to do is enough, and what they did in the program stays.
        ok(send(HttpMethod.PUT, nate, program(natePersonId, home), program("Strong at Home", 1,
                row(1, push, home.get("workouts").get(0).get("id").asLong()),
                row(2, push, home.get("workouts").get(1).get("id").asLong()))));
        send(HttpMethod.DELETE, nate, routine(natePersonId, legs), null).andExpect(status().isNoContent());
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push");
        assertThat(open(nate, natePersonId, home).get("mine").get("entries")).hasSize(2);
    }

    @Test
    @DisplayName("a Family routine in somebody else's program stays, and stays Family, and the refusal says whose it is")
    void routineInUseBySomebodyElse() throws Exception {
        Map<String, Object> family = new HashMap<>(steps("Legs"));
        family.put("family", true);
        ok(send(HttpMethod.PUT, nate, routine(natePersonId, legs), family));
        JsonNode sams = ok(send(HttpMethod.POST, sam, programs(samPersonId), program("Sam's Four Weeks", 1, row(1, legs))));

        assertThat(refusedDelete(nate, natePersonId, legs))
                .isEqualTo("This routine is in Sam's program \"Sam's Four Weeks\". Take it out of that program first.");
        // From Sam's own list it is simply the program.
        assertThat(refusedDelete(nate, samPersonId, legs))
                .isEqualTo("This routine is in the program \"Sam's Four Weeks\". Take it out of that program first.");
        family.put("family", false);
        assertThat(message(send(HttpMethod.PUT, nate, routine(natePersonId, legs), family).andExpect(status().isConflict())))
                .isEqualTo("Sam's program \"Sam's Four Weeks\" needs this routine, so it stays a Family routine.");
        assertThat(texts(open(sam, samPersonId, sams).get("workouts"), "name")).containsExactly("Legs");

        send(HttpMethod.DELETE, nate, program(samPersonId, sams), null).andExpect(status().isNoContent());
        send(HttpMethod.DELETE, nate, routine(natePersonId, legs), null).andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("a trainer can't delete a routine out of a client's program, and a client isn't told about anybody else's")
    void routineInUseByAClient() throws Exception {
        // Sam's login made this one for everybody, and Nate uses it. On Pro, people stop seeing each other.
        Map<String, Object> family = new HashMap<>(steps("Shared"));
        family.put("family", true);
        long shared = ok(send(HttpMethod.POST, sam, "/api/people/" + samPersonId + "/routines", family)).get("id").asLong();
        ok(send(HttpMethod.POST, nate, programs(natePersonId), program("Private Plan", 1, row(1, shared))));
        testSupport("/api/auth/test/billing-plan", "email", nateEmail, "plan", "PRO");
        assertThat(refusedDelete(sam, samPersonId, shared))
                .isEqualTo("This routine is in somebody else's program. Take it out of that program first.");

        long clients = routine(nate, samPersonId, "Client's");
        ok(send(HttpMethod.POST, nate, programs(samPersonId), program("Client Plan", 1, row(1, clients))));
        assertThat(refusedDelete(nate, samPersonId, clients))
                .isEqualTo("This routine is in the program \"Client Plan\". Take it out of that program first.");
    }

    @Test
    @DisplayName("a routine that lives inside a program is on no list, comes only when asked for, and goes when the program lets go of it")
    void ownRoutines() throws Exception {
        JsonNode made = make("Plan");
        jdbc.update("UPDATE routines SET program_id = ? WHERE id = ?", made.get("id").asLong(), push);

        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Legs");
        // The whole list still reorders without it.
        ok(send(HttpMethod.PUT, nate, "/api/people/" + natePersonId + "/routines/order", Map.of("routineIds", List.of(legs))));
        JsonNode all = ok(send(HttpMethod.GET, nate, "/api/people/" + natePersonId + "/routines?programs=true", null));
        assertThat(texts(all, "name")).containsExactly("Legs", "Push");
        assertThat(all.get(1).get("programId").asLong()).isEqualTo(made.get("id").asLong());
        JsonNode open = open(nate, natePersonId, made);
        assertThat(open.get("workouts").get(1).get("own").asBoolean()).isTrue();
        // Another program can't use it.
        send(HttpMethod.POST, nate, programs(natePersonId), program("Other", 1, row(1, push))).andExpect(status().isNotFound());
        // A copy of it is an ordinary routine, under its own name.
        ok(send(HttpMethod.POST, nate, routine(natePersonId, push) + "/copy", Map.of("targetPersonIds", List.of(natePersonId))));
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");

        ok(send(HttpMethod.PUT, nate, program(natePersonId, made), program("Plan", 1, row(1, legs))));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routines WHERE id = ?", Integer.class, push)).isZero();
    }

    @Test
    @DisplayName("deleting a program takes its own routines and what was done in it, and leaves the rest")
    void deletesWhole() throws Exception {
        JsonNode made = make("Plan");
        jdbc.update("UPDATE routines SET program_id = ? WHERE id = ?", made.get("id").asLong(), push);
        start(nate, natePersonId, made, Map.of());
        done(nate, natePersonId, made, 0);

        send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isNoContent());

        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Legs");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routines WHERE id = ?", Integer.class, push)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM program_people WHERE program_id = ?", Integer.class,
                made.get("id").asLong())).isZero();
    }

    // ── Doing one ───────────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("starting another program stops the first, and coming back finds everything where it was")
    void oneAtATime() throws Exception {
        JsonNode first = make("First");
        JsonNode second = make("Second");
        JsonNode started = start(nate, natePersonId, first, Map.of("trainingDays", 21));
        assertThat(started.get("mine").get("trainingDays").asInt()).isEqualTo(21);
        assertThat(started.get("people").get(0).asLong()).isEqualTo(natePersonId);
        done(nate, natePersonId, first, 0);

        start(nate, natePersonId, second, Map.of());
        assertThat(open(nate, natePersonId, first).get("mine").get("endedAt").isNull()).isFalse();
        assertThat(open(nate, natePersonId, first).get("people")).isEmpty();

        JsonNode back = start(nate, natePersonId, first, Map.of());
        assertThat(back.get("mine").get("endedAt").isNull()).isTrue();
        assertThat(texts(back.get("mine").get("entries"), "kind")).containsExactly("DONE");
        assertThat(open(nate, natePersonId, second).get("mine").get("endedAt").isNull()).isFalse();
    }

    @Test
    @DisplayName("starting at a later week is kept as an entry, and starting at the beginning needs none")
    void startsLater() throws Exception {
        JsonNode made = make("Plan");
        assertThat(start(nate, natePersonId, made, Map.of("startAt", Map.of("lap", 1, "week", 1)))
                .get("mine").get("entries")).isEmpty();
        JsonNode over = start(nate, natePersonId, made, Map.of("startAt", Map.of("lap", 2, "week", 1)));
        JsonNode entry = over.get("mine").get("entries").get(0);
        assertThat(entry.get("kind").asText()).isEqualTo("GO_TO");
        assertThat(entry.get("lap").asInt()).isEqualTo(2);
        assertThat(entry.get("week").asInt()).isEqualTo(1);
    }

    @Test
    @DisplayName("a second person makes the program and its routines Family, each with their own progress")
    void together() throws Exception {
        JsonNode made = ok(send(HttpMethod.POST, nate, programs(samPersonId),
                program("Plan", 1, row(1, routine(nate, samPersonId, "Sam's")))));
        JsonNode started = start(nate, samPersonId, made, Map.of("personIds", List.of(samPersonId, natePersonId)));

        assertThat(started.get("family").asBoolean()).isTrue();
        assertThat(started.get("people")).hasSize(2);
        assertThat(texts(list(nate, natePersonId), "name")).containsExactly("Plan");
        assertThat(texts(routines(nate, natePersonId), "name")).contains("Sam's");
        done(nate, natePersonId, made, 0);
        assertThat(open(nate, natePersonId, made).get("mine").get("entries")).hasSize(1);
        assertThat(open(nate, samPersonId, made).get("mine").get("entries")).isEmpty();

        // Nate made it, so Sam's login does it and sets their own days, and doesn't change it.
        ok(send(HttpMethod.PUT, sam, program(samPersonId, made) + "/training-days", Map.of("trainingDays", 3)));
        assertThat(open(sam, samPersonId, made).get("editable").asBoolean()).isFalse();
        send(HttpMethod.PUT, sam, program(samPersonId, made), program("Mine", 1, row(1, legs))).andExpect(status().isForbidden());
        send(HttpMethod.DELETE, sam, program(samPersonId, made), null).andExpect(status().isForbidden());
        // Its routine stays Family while everyone doing the program needs it.
        long shared = made.get("workouts").get(0).get("routineId").asLong();
        Map<String, Object> off = new HashMap<>(steps("Sam's"));
        off.put("family", false);
        send(HttpMethod.PUT, nate, routine(natePersonId, shared), off).andExpect(status().isConflict());

        // Removing Sam leaves the program with the household.
        send(HttpMethod.DELETE, nate, "/api/people/" + samPersonId, null).andExpect(status().is2xxSuccessful());
        assertThat(open(nate, natePersonId, made).get("people")).hasSize(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM program_people WHERE person_id = ?", Integer.class, samPersonId)).isZero();
    }

    @Test
    @DisplayName("removing a person takes their own programs with them")
    void removingAPerson() throws Exception {
        JsonNode made = ok(send(HttpMethod.POST, nate, programs(samPersonId),
                program("Plan", 1, row(1, routine(nate, samPersonId, "Sam's")))));
        jdbc.update("UPDATE routines SET program_id = ? WHERE person_id = ?", made.get("id").asLong(), samPersonId);
        start(nate, samPersonId, made, Map.of());
        send(HttpMethod.DELETE, nate, "/api/people/" + samPersonId, null).andExpect(status().is2xxSuccessful());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM programs WHERE id = ?", Integer.class, made.get("id").asLong())).isZero();
    }

    // ── What they did ───────────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("an entry sent twice is kept once, and they come back in the order they happened")
    void entries() throws Exception {
        JsonNode made = make("Plan");
        start(nate, natePersonId, made, Map.of());
        long workout = made.get("workouts").get(0).get("id").asLong();
        Map<String, Object> skipped = Map.of("key", key(), "kind", "SKIPPED", "lap", 1, "workoutId", workout,
                "routineName", "Legs", "happenedAt", "2026-12-20T10:00:00Z");
        Map<String, Object> earlier = Map.of("key", key(), "kind", "DONE", "lap", 1, "workoutId", workout,
                "happenedAt", "2026-12-19T10:00:00Z");
        record(nate, natePersonId, made, skipped);
        record(nate, natePersonId, made, skipped);
        record(nate, natePersonId, made, earlier);

        JsonNode kept = open(nate, natePersonId, made).get("mine").get("entries");
        assertThat(texts(kept, "kind")).containsExactly("DONE", "SKIPPED");
        assertThat(kept.get(1).get("routineName").asText()).isEqualTo("Legs");
    }

    @Test
    @DisplayName("nothing somebody did is refused: a program they stopped still takes it, one that is gone quietly doesn't")
    void neverRefuses() throws Exception {
        JsonNode made = make("Plan");
        done(nate, natePersonId, made, 0); // never started: nothing to add it to
        start(nate, natePersonId, made, Map.of());
        ok(send(HttpMethod.POST, nate, program(natePersonId, made) + "/stop", null));
        done(nate, natePersonId, made, 0);
        assertThat(open(nate, natePersonId, made).get("mine").get("entries")).hasSize(1);
        // A clock running ahead can't put it in the future.
        Map<String, Object> ahead = new HashMap<>(Map.of("key", key(), "kind", "GO_TO", "lap", 1, "week", 1,
                "happenedAt", "2999-01-01T00:00:00Z"));
        record(nate, natePersonId, made, ahead);
        assertThat(open(nate, natePersonId, made).get("mine").get("entries").get(1).get("happenedAt").asText()).doesNotStartWith("2999");
        // Another household's program, by its id, changes nothing there.
        send(HttpMethod.POST, fran, program(franPersonId, made) + "/entries", ahead).andExpect(status().isNoContent());
        assertThat(open(nate, natePersonId, made).get("mine").get("entries")).hasSize(2);
        send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isNoContent());
        done(nate, natePersonId, made, 0);
        // Only what could never be right is.
        send(HttpMethod.POST, nate, program(natePersonId, made) + "/entries", Map.of("key", key(), "kind", "EATEN"))
                .andExpect(status().isBadRequest());
    }

    // ── In History ──────────────────────────────────────────────────────────────────────────

    // Nate, 2026-12-29: which program a workout belongs to shows in History, with its database change (V235).
    @Test
    @DisplayName("a workout keeps the program's name and week as they were that day, through a rename and a delete")
    void inHistory() throws Exception {
        JsonNode made = make("Plan");
        start(nate, natePersonId, made, Map.of());
        long second = made.get("workouts").get(1).get("id").asLong();
        String key = key();
        doRoutine(nate, natePersonId, key, push, second, 6); // the third time around: week 6 of its page
        Map<String, Object> was = Map.of("id", made.get("id").asLong(), "name", "Plan", "week", 6);
        assertThat(runs(nate, natePersonId)).containsExactly(was);

        ok(send(HttpMethod.PUT, nate, program(natePersonId, made),
                program("Renamed", 1, row(1, legs), row(2, push, second))));
        doRoutine(nate, natePersonId, key, push, second, 9); // a later set of the same workout changes nothing
        assertThat(runs(nate, natePersonId)).containsExactly(was);

        send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isNoContent());
        assertThat(runs(nate, natePersonId)).containsExactly(was);
    }

    @Test
    @DisplayName("an app that sends no week gets the workout's own, and a routine done on its own names no program")
    void inHistoryWithoutAWeek() throws Exception {
        JsonNode made = make("Plan");
        start(nate, natePersonId, made, Map.of());
        doRoutine(nate, natePersonId, key(), push, made.get("workouts").get(1).get("id").asLong(), null);
        assertThat(runs(nate, natePersonId)).containsExactly(Map.of("id", made.get("id").asLong(), "name", "Plan", "week", 2));
        doRoutine(nate, natePersonId, key(), legs, null, null);
        assertThat(runs(nate, natePersonId)).hasSize(2).contains(Map.of());
    }

    @Test
    @DisplayName("somebody not doing the program gets its name from nowhere: the set is kept, without it")
    void inHistoryOnlyYourOwn() throws Exception {
        JsonNode made = make("Plan");
        start(nate, natePersonId, made, Map.of());
        long workout = made.get("workouts").get(0).get("id").asLong();
        doRoutine(fran, franPersonId, key(), routine(fran, franPersonId, "Legs"), workout, 1);
        doRoutine(sam, samPersonId, key(), routine(sam, samPersonId, "Legs"), workout, 1);
        assertThat(runs(fran, franPersonId)).containsExactly(Map.of());
        assertThat(runs(sam, samPersonId)).containsExactly(Map.of());
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    // One set of a routine, as a place in a program when `workoutId` is given.
    private void doRoutine(String token, long personId, String key, Long routineId, Long workoutId, Integer week) throws Exception {
        Map<String, Object> run = new HashMap<>();
        run.put("key", key);
        run.put("routineId", routineId);
        run.put("routineName", "Legs");
        run.put("programWorkoutId", workoutId);
        run.put("programWeek", week);
        long exerciseId = json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(0).get("id").asLong();
        ok(send(HttpMethod.POST, token, "/api/people/" + personId + "/live-sets", Map.of("exerciseId", exerciseId,
                "weight", 50, "reps", 8, "idempotencyKey", key(), "routineRun", run)));
    }

    // The program each run in History was done in, as the app gets it; an empty one names none.
    private List<Map<String, Object>> runs(String token, long personId) throws Exception {
        List<Map<String, Object>> programs = new ArrayList<>();
        for (JsonNode session : ok(send(HttpMethod.GET, token, "/api/people/" + personId + "/history", null))) {
            for (JsonNode run : session.get("runs")) {
                JsonNode program = run.path("program");
                programs.add(program.isMissingNode() ? Map.of()
                        : Map.of("id", program.get("id").asLong(), "name", program.get("name").asText(), "week", program.get("week").asInt()));
            }
        }
        return programs;
    }

    private JsonNode make(String name) throws Exception {
        return ok(send(HttpMethod.POST, nate, programs(natePersonId), program(name, 1, row(1, legs), row(2, push))));
    }

    private String refusedDelete(String token, long personId, long routineId) throws Exception {
        return message(send(HttpMethod.DELETE, token, routine(personId, routineId), null).andExpect(status().isConflict()));
    }

    private String message(ResultActions refused) throws Exception {
        return json(refused).get("message").asText();
    }

    private JsonNode start(String token, long personId, JsonNode made, Map<String, Object> body) throws Exception {
        return ok(send(HttpMethod.POST, token, program(personId, made) + "/start", body));
    }

    private JsonNode open(String token, long personId, JsonNode made) throws Exception {
        return StreamSupport.stream(list(token, personId).spliterator(), false)
                .filter(p -> p.get("id").equals(made.get("id"))).findFirst().orElseThrow();
    }

    private JsonNode list(String token, long personId) throws Exception {
        return ok(send(HttpMethod.GET, token, programs(personId), null));
    }

    private JsonNode routines(String token, long personId) throws Exception {
        return ok(send(HttpMethod.GET, token, "/api/people/" + personId + "/routines", null));
    }

    private void done(String token, long personId, JsonNode made, int index) throws Exception {
        record(token, personId, made, Map.of("key", key(), "kind", "DONE", "lap", 1,
                "workoutId", made.get("workouts").get(index).get("id").asLong()));
    }

    private void record(String token, long personId, JsonNode made, Map<String, Object> entry) throws Exception {
        send(HttpMethod.POST, token, program(personId, made) + "/entries", entry).andExpect(status().isNoContent());
    }

    private static String key() {
        return UUID.randomUUID().toString();
    }

    private static String programs(long personId) {
        return "/api/people/" + personId + "/programs";
    }

    private static String program(long personId, JsonNode made) {
        return programs(personId) + "/" + made.get("id").asLong();
    }

    private static String routine(long personId, long routineId) {
        return "/api/people/" + personId + "/routines/" + routineId;
    }

    @SafeVarargs
    private static Map<String, Object> program(String name, int timesAround, Map<String, Object>... workouts) {
        return Map.of("name", name, "timesAround", timesAround, "workouts", List.of(workouts));
    }

    private static Map<String, Object> row(int week, long routineId) {
        return Map.of("week", week, "routineId", routineId);
    }

    private static Map<String, Object> row(int week, long routineId, long id) {
        return Map.of("week", week, "routineId", routineId, "id", id);
    }

    private Map<String, Object> steps(String name) throws Exception {
        long exerciseId = json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(0).get("id").asLong();
        return Map.of("name", name, "exercises", List.of(Map.of("exerciseId", exerciseId)));
    }

    private long routine(String token, long personId, String name) throws Exception {
        return ok(send(HttpMethod.POST, token, "/api/people/" + personId + "/routines", steps(name))).get("id").asLong();
    }

    private static List<String> texts(JsonNode array, String field) {
        return new ArrayList<>(StreamSupport.stream(array.spliterator(), false).map(n -> n.get(field).asText()).toList());
    }

    private JsonNode ok(ResultActions actions) throws Exception {
        return json(actions.andExpect(status().isOk()));
    }

    private void testSupport(String path, String... params) throws Exception {
        MockHttpServletRequestBuilder call = post(path).header("X-E2E-Test-Key", TEST_KEY);
        for (int i = 0; i < params.length; i += 2) {
            call.param(params[i], params[i + 1]);
        }
        mockMvc.perform(call).andExpect(status().isNoContent());
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private ResultActions send(HttpMethod method, String token, String path, Object body) throws Exception {
        MockHttpServletRequestBuilder call = request(method, path).header("Authorization", "Bearer " + token);
        if (body != null) {
            call.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(call);
    }
}
