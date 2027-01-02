package com.worktrac.backend.program;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
    @DisplayName("a saved program comes back week by week, and the person's own routines are still on their list")
    void savesAndReads() throws Exception {
        JsonNode made = ok(send(HttpMethod.POST, nate, programs(natePersonId),
                program(" Strong at Home ", 3, row(1, legs), row(1, push), row(2, legs))));

        assertThat(made.get("name").asText()).isEqualTo("Strong at Home");
        assertThat(made.get("timesAround").asInt()).isEqualTo(3);
        assertThat(texts(made.get("workouts"), "name")).containsExactly("Legs", "Push", "Legs");
        assertThat(texts(made.get("workouts"), "week")).containsExactly("1", "1", "2");
        assertThat(made.get("mine").isNull()).isTrue();

        assertThat(texts(list(nate, natePersonId), "name")).containsExactly("Strong at Home");
        // Nate, 2026-12-30: a program always has its own copy of every routine, one of each.
        assertThat(texts(made.get("workouts"), "own")).containsOnly("true");
        assertThat(texts(made.get("workouts"), "routineId")).doesNotContain(legs + "", push + "").hasSize(3).satisfies(ids ->
                assertThat(ids.get(0)).isEqualTo(ids.get(2)));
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

    // ── The program's own copies ────────────────────────────────────────────────────────────

    // Nate, 2026-12-30: "If you edit a routine inside a program, it just edits that specific program's instance of
    // the routine, right?"
    @Test
    @DisplayName("changing a routine in one place leaves it as it was in the others, and the listed one can be deleted")
    void changesOnePlace() throws Exception {
        JsonNode home = make("Strong at Home");
        JsonNode gym = make("At the Gym");
        long own = home.get("workouts").get(0).get("routineId").asLong();

        ok(send(HttpMethod.PUT, nate, routine(natePersonId, own), steps("Legs at Home")));
        ok(send(HttpMethod.PUT, nate, routine(natePersonId, legs), steps("My Legs")));

        assertThat(texts(open(nate, natePersonId, home).get("workouts"), "name")).containsExactly("Legs at Home", "Push");
        assertThat(texts(open(nate, natePersonId, gym).get("workouts"), "name")).containsExactly("Legs", "Push");
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "My Legs");
        JsonNode inside = routineById(natePersonId, own);
        assertThat(inside.get("listedRoutineId").asLong()).isEqualTo(legs);
        assertThat(inside.get("editedInProgram").asBoolean()).isTrue();
        assertThat(routineById(natePersonId, gym.get("workouts").get(0).get("routineId").asLong()).get("editedInProgram").asBoolean()).isFalse();
        assertThat(inside.get("programId").asLong()).isEqualTo(home.get("id").asLong());

        send(HttpMethod.DELETE, nate, routine(natePersonId, legs), null).andExpect(status().isNoContent());
        assertThat(texts(open(nate, natePersonId, gym).get("workouts"), "name")).containsExactly("Legs", "Push");
    }

    @Test
    @DisplayName("a routine changed while the program is being built is changed only in the program, a new exercise's numbers for one week too")
    void changedBeforeItIsSaved() throws Exception {
        long exercise = json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(1).get("id").asLong();
        long step = routineById(natePersonId, legs).get("exercises").get(0).get("id").asLong();
        Map<String, Object> changes = Map.of("name", "Legs and Core", "exercises", List.of(
                Map.of("id", -1, "exerciseId", exercise, "targetReps", 12),
                Map.of("id", step, "exerciseId", json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(0).get("id").asLong())));
        Map<String, Object> second = new HashMap<>(row(2, legs));
        second.put("targets", List.of(Map.of("stepId", -1, "targetReps", 5), Map.of("stepId", step, "targetReps", 6)));
        Map<String, Object> request = new HashMap<>(program("Plan", 1, row(1, legs), second));
        request.put("routines", List.of(Map.of("routineId", legs, "changes", changes)));

        JsonNode made = ok(send(HttpMethod.POST, nate, programs(natePersonId), request));

        assertThat(texts(made.get("workouts"), "name")).containsExactly("Legs and Core", "Legs and Core");
        JsonNode inside = routineById(natePersonId, made.get("workouts").get(0).get("routineId").asLong());
        assertThat(inside.get("exercises")).hasSize(2);
        assertThat(inside.get("exercises").get(0).get("targetReps").asInt()).isEqualTo(12);
        JsonNode targets = made.get("workouts").get(1).get("targets");
        assertThat(texts(targets, "targetReps")).containsExactly("5", "6");
        assertThat(texts(targets, "stepId")).isEqualTo(texts(inside.get("exercises"), "id"));
        assertThat(routineById(natePersonId, legs).get("exercises")).hasSize(1);
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");
    }

    // Nate, 2026-12-31: "why would it ever be hidden?" The changed version and the person's own can both be in a program.
    @Test
    @DisplayName("a routine changed in the program and the person's own can both be in it, in one save and in a later one")
    void bothVersions() throws Exception {
        long exercise = json(send(HttpMethod.GET, nate, "/api/exercises", null)).get(0).get("id").asLong();
        long step = routineById(natePersonId, legs).get("exercises").get(0).get("id").asLong();
        Map<String, Object> changes = Map.of("name", "Short Legs", "exercises", List.of(Map.of("id", step, "exerciseId", exercise)));
        Map<String, Object> request = new HashMap<>(program("Plan", 1, row(1, legs), row(2, -5), row(3, -5)));
        request.put("routines", List.of(Map.of("routineId", legs, "changes", changes), Map.of("routineId", legs, "namedAs", -5)));

        JsonNode made = ok(send(HttpMethod.POST, nate, programs(natePersonId), request));

        assertThat(texts(made.get("workouts"), "name")).containsExactly("Short Legs", "Legs", "Legs");
        List<String> ids = texts(made.get("workouts"), "routineId");
        assertThat(ids.get(1)).isEqualTo(ids.get(2)).isNotEqualTo(ids.get(0)).isNotEqualTo(legs + "");

        // Later, the changed one's workout becomes the person's own, and keeps its place and what was done in it.
        long first = made.get("workouts").get(0).get("id").asLong();
        Map<String, Object> later = new HashMap<>(program("Plan", 1, row(1, -9, first),
                row(2, Long.parseLong(ids.get(0)), made.get("workouts").get(1).get("id").asLong())));
        later.put("routines", List.of(Map.of("routineId", legs, "namedAs", -9)));
        JsonNode saved = ok(send(HttpMethod.PUT, nate, program(natePersonId, made), later));

        assertThat(texts(saved.get("workouts"), "name")).containsExactly("Legs", "Short Legs");
        assertThat(saved.get("workouts").get(0).get("id").asLong()).isEqualTo(first);
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");

        Map<String, Object> unknown = program("Plan", 1, row(1, -3));
        send(HttpMethod.POST, nate, programs(natePersonId), unknown).andExpect(status().isNotFound());
    }

    // Nate's test copy, 2026-12-30: "have to keep their place, ticks and history when they get their own copies".
    @Test
    @DisplayName("a program from before gets its copies with its next save: place, ticks and everybody's numbers stay, and it is no new version")
    void olderProgram() throws Exception {
        Map<String, Object> second = new HashMap<>(row(2, legs));
        long step = routineById(natePersonId, legs).get("exercises").get(0).get("id").asLong();
        second.put("targets", List.of(Map.of("stepId", step, "targetReps", 5, "targetSetCount", 4)));
        JsonNode made = older(ok(send(HttpMethod.POST, nate, programs(natePersonId), program("Plan", 1, row(1, legs), second, row(2, push)))));
        JsonNode sams = older(ok(send(HttpMethod.POST, nate, programs(samPersonId), program("Other", 1, row(1, routine(nate, samPersonId, "Sam's"))))));
        long week2 = made.get("workouts").get(1).get("id").asLong();
        jdbc.update("INSERT INTO program_workout_targets (program_workout_id, routine_step_id, person_id, position, target_reps, set_count) "
                + "VALUES (?, ?, ?, 1, 15, 2)", week2, step, samPersonId);
        start(nate, natePersonId, made, Map.of());
        done(nate, natePersonId, made, 0);
        assertThat(texts(open(nate, natePersonId, made).get("workouts"), "routineId")).containsExactly(legs + "", legs + "", push + "");

        List<Map<String, Object>> rows = new ArrayList<>();
        made.get("workouts").forEach(w -> rows.add(row(w.get("week").asInt(), w.get("routineId").asLong(), w.get("id").asLong())));
        Map<String, Object> asItIs = Map.of("name", "Plan", "timesAround", 1, "workouts", rows);
        JsonNode saved = ok(send(HttpMethod.PUT, nate, program(natePersonId, made), asItIs));

        assertThat(texts(saved.get("workouts"), "own")).containsOnly("true");
        assertThat(texts(saved.get("workouts"), "id")).isEqualTo(texts(made.get("workouts"), "id"));
        assertThat(saved.get("version")).isEqualTo(made.get("version"));
        assertThat(texts(saved.get("mine").get("entries"), "kind")).containsExactly("DONE");
        long own = routineById(natePersonId, saved.get("workouts").get(1).get("routineId").asLong()).get("exercises").get(0).get("id").asLong();
        assertThat(saved.get("workouts").get(1).get("targets").get(0).get("stepId").asLong()).isEqualTo(own);
        assertThat(jdbc.queryForList("SELECT target_reps FROM program_workout_targets WHERE program_workout_id = ? AND routine_step_id = ? "
                + "ORDER BY target_reps", Integer.class, week2, own)).containsExactly(5, 15);
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");

        // The same save again, its answer lost on the way: still one copy of each.
        JsonNode again = ok(send(HttpMethod.PUT, nate, program(natePersonId, made), asItIs));
        assertThat(texts(again.get("workouts"), "routineId")).isEqualTo(texts(saved.get("workouts"), "routineId"));
        assertThat(again.get("version")).isEqualTo(made.get("version"));

        // Starting one with family gives it its copies as well, so nothing lands on anybody's list.
        JsonNode started = start(nate, samPersonId, sams, Map.of("personIds", List.of(samPersonId, natePersonId)));
        assertThat(texts(started.get("workouts"), "own")).containsOnly("true");
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");
        assertThat(texts(routines(nate, samPersonId), "name")).containsExactly("Sam's");
    }

    // ── A listed routine in a program from before it had its own copies ─────────────────────

    @Test
    @DisplayName("a routine in programs can't be deleted, finished ones too, and the refusal names every one")
    void routineInUse() throws Exception {
        JsonNode home = older(make("Strong at Home"));
        JsonNode gym = older(ok(send(HttpMethod.POST, nate, programs(natePersonId), program("At the Gym", 1, row(1, legs), row(2, legs)))));
        assertThat(refusedDelete(nate, natePersonId, legs)).isEqualTo("This routine is in the program \"At the Gym\" and "
                + "the program \"Strong at Home\". Take it out of those programs first.");

        start(nate, natePersonId, home, Map.of());
        done(nate, natePersonId, home, 0);
        done(nate, natePersonId, home, 1);
        send(HttpMethod.DELETE, nate, program(natePersonId, gym), null).andExpect(status().isNoContent());
        assertThat(refusedDelete(nate, natePersonId, legs))
                .isEqualTo("This routine is in the program \"Strong at Home\". Take it out of that program first.");

        // Saving it is enough, since that gives it its own, and what they did in the program stays.
        ok(send(HttpMethod.PUT, nate, program(natePersonId, home), program("Strong at Home", 1,
                row(1, push, home.get("workouts").get(0).get("id").asLong()),
                row(2, push, home.get("workouts").get(1).get("id").asLong()))));
        send(HttpMethod.DELETE, nate, routine(natePersonId, legs), null).andExpect(status().isNoContent());
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push");
        assertThat(open(nate, natePersonId, home).get("mine").get("entries")).hasSize(2);
    }

    // 2.7's end user test, GAP-F4: its step stayed behind, with no boxes and no word why.
    @Test
    @DisplayName("an exercise of your own can't be deleted while a routine or a program has it, and the refusal names them")
    void exerciseInUse() throws Exception {
        long row = ok(send(HttpMethod.POST, nate, "/api/exercises", Map.of("name", "Band Row"))).get("id").asLong();
        long push = ok(send(HttpMethod.POST, nate, "/api/exercises", Map.of("name", "Band Push"))).get("id").asLong();
        long day = ok(send(HttpMethod.POST, nate, "/api/people/" + natePersonId + "/routines", Map.of("name", "Band Day",
                "exercises", List.of(Map.of("exerciseId", push, "alternatives", List.of(Map.of("exerciseId", row)))))))
                .get("id").asLong();
        JsonNode plan = ok(send(HttpMethod.POST, nate, programs(natePersonId), program("Band Plan", 1, row(1, day))));

        String exercise = "/api/exercises/" + row;
        assertThat(message(send(HttpMethod.DELETE, nate, exercise, null).andExpect(status().isConflict())))
                .isEqualTo("Band Row is in Band Day and Band Plan. Take it out there first.");
        send(HttpMethod.DELETE, nate, routine(natePersonId, day), null).andExpect(status().isNoContent());
        assertThat(message(send(HttpMethod.DELETE, nate, exercise, null).andExpect(status().isConflict())))
                .isEqualTo("Band Row is in Band Plan. Take it out there first.");
        send(HttpMethod.DELETE, nate, program(natePersonId, plan), null).andExpect(status().isNoContent());
        send(HttpMethod.DELETE, nate, exercise, null).andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("a Family routine in somebody else's program stays, and stays Family, and the refusal says whose it is")
    void routineInUseBySomebodyElse() throws Exception {
        Map<String, Object> family = new HashMap<>(steps("Legs"));
        family.put("family", true);
        ok(send(HttpMethod.PUT, nate, routine(natePersonId, legs), family));
        JsonNode sams = older(ok(send(HttpMethod.POST, sam, programs(samPersonId), program("Sam's Four Weeks", 1, row(1, legs)))));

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
        older(ok(send(HttpMethod.POST, nate, programs(natePersonId), program("Private Plan", 1, row(1, shared)))));
        testSupport("/api/auth/test/billing-plan", "email", nateEmail, "plan", "PRO");
        assertThat(refusedDelete(sam, samPersonId, shared))
                .isEqualTo("This routine is in somebody else's program. Take it out of that program first.");

        long clients = routine(nate, samPersonId, "Client's");
        older(ok(send(HttpMethod.POST, nate, programs(samPersonId), program("Client Plan", 1, row(1, clients)))));
        assertThat(refusedDelete(nate, samPersonId, clients))
                .isEqualTo("This routine is in the program \"Client Plan\". Take it out of that program first.");
    }

    @Test
    @DisplayName("a routine that lives inside a program is on no list, comes only when asked for, and goes when the program lets go of it")
    void ownRoutines() throws Exception {
        JsonNode made = make("Plan");
        long own = made.get("workouts").get(1).get("routineId").asLong();

        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");
        // The whole list still reorders without it.
        ok(send(HttpMethod.PUT, nate, "/api/people/" + natePersonId + "/routines/order", Map.of("routineIds", List.of(legs, push))));
        JsonNode all = ok(send(HttpMethod.GET, nate, "/api/people/" + natePersonId + "/routines?programs=true", null));
        assertThat(texts(all, "name")).containsExactlyInAnyOrder("Legs", "Push", "Legs", "Push");
        assertThat(routineById(natePersonId, own).get("programId").asLong()).isEqualTo(made.get("id").asLong());
        JsonNode open = open(nate, natePersonId, made);
        assertThat(open.get("workouts").get(1).get("own").asBoolean()).isTrue();
        // Another program can't use it.
        send(HttpMethod.POST, nate, programs(natePersonId), program("Other", 1, row(1, own))).andExpect(status().isNotFound());
        // A copy of it is an ordinary routine, under its own name.
        ok(send(HttpMethod.POST, nate, routine(natePersonId, own) + "/copy", Map.of("targetPersonIds", List.of(natePersonId))));
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs", "Push");

        ok(send(HttpMethod.PUT, nate, program(natePersonId, made), program("Plan", 1, row(1, legs))));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routines WHERE id = ?", Integer.class, own)).isZero();
    }

    @Test
    @DisplayName("deleting a program takes its own routines and what was done in it, and leaves the rest")
    void deletesWhole() throws Exception {
        JsonNode made = make("Plan");
        start(nate, natePersonId, made, Map.of());
        done(nate, natePersonId, made, 0);

        send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isNoContent());

        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");
        assertThat(ok(send(HttpMethod.GET, nate, "/api/people/" + natePersonId + "/routines?programs=true", null))).hasSize(2);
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
    @DisplayName("somebody already in the program keeps their place when another person starts it with them ticked")
    void keepsTheirPlace() throws Exception {
        JsonNode made = make("Plan");
        start(nate, natePersonId, made, Map.of("personIds", List.of(natePersonId, samPersonId)));
        done(nate, samPersonId, made, 0);
        done(nate, natePersonId, made, 0);

        start(nate, natePersonId, made, Map.of("personIds", List.of(natePersonId, samPersonId),
                "startAt", Map.of("lap", 1, "week", 1)));

        assertThat(texts(open(nate, samPersonId, made).get("mine").get("entries"), "kind")).containsExactly("DONE");
        assertThat(texts(open(nate, natePersonId, made).get("mine").get("entries"), "kind")).containsExactly("DONE", "GO_TO");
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
        // Its routines come with it, and nobody's Routines list has them.
        assertThat(texts(routines(nate, natePersonId), "name")).containsExactly("Push", "Legs");
        assertThat(routineById(natePersonId, started.get("workouts").get(0).get("routineId").asLong()).get("family").asBoolean()).isTrue();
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
    @DisplayName("a routine on the list counts the times it was done in a program, which keeps them when it is deleted")
    void countsOnTheListedRoutine() throws Exception {
        doRoutine(nate, natePersonId, key(), legs, null, null);
        doRoutine(nate, natePersonId, key(), legs, null, null);
        JsonNode made = make("Plan");
        long copy = made.get("workouts").get(0).get("routineId").asLong();
        // Changed in the program only.
        ok(send(HttpMethod.PUT, nate, routine(natePersonId, copy), steps("Legs, heavy")));
        start(nate, natePersonId, made, Map.of());
        assertThat(routineById(natePersonId, copy).get("timesDone").asInt()).isEqualTo(2);

        String key = key();
        doRoutine(nate, natePersonId, key, copy, made.get("workouts").get(0).get("id").asLong(), 1);

        for (long id : List.of(legs, copy)) {
            assertThat(routineById(natePersonId, id).get("timesDone").asInt()).isEqualTo(3);
            assertThat(routineById(natePersonId, id).get("lastRunKey").asText()).isEqualTo(key);
        }
        assertThat(routineById(natePersonId, push).get("timesDone").asInt()).isZero();
        JsonNode report = ok(send(HttpMethod.GET, nate, routine(natePersonId, legs) + "/report", null));
        assertThat(report.get("timesDone").asInt()).isEqualTo(3);

        end(key);
        List<Map<String, Object>> months = historyMonths(natePersonId);
        send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isNoContent());
        assertThat(routineById(natePersonId, legs).get("timesDone").asInt()).isEqualTo(3);
        // A device that holds the month hears that the workout's routine is another.
        assertThat(historyMonths(natePersonId)).isNotEqualTo(months);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE person_id = ? AND routine_id = ?", Integer.class,
                natePersonId, legs)).isEqualTo(3);
    }

    @Test
    @DisplayName("so do the times done in a routine taken out of the program, and nobody else's are touched")
    void countsWhenTakenOut() throws Exception {
        JsonNode made = make("Plan");
        long copy = made.get("workouts").get(0).get("routineId").asLong();
        long kept = made.get("workouts").get(1).get("routineId").asLong();
        for (long id : List.of(copy, kept)) {
            String key = key();
            doRoutine(nate, natePersonId, key, id, null, null);
            end(key);
        }
        long franLegs = routine(fran, franPersonId, "Legs");
        doRoutine(fran, franPersonId, key(), franLegs, null, null);

        ok(send(HttpMethod.PUT, nate, program(natePersonId, made),
                program("Plan", 1, row(1, kept, made.get("workouts").get(1).get("id").asLong()))));

        assertThat(routineById(natePersonId, legs).get("timesDone").asInt()).isEqualTo(1);
        assertThat(routineById(natePersonId, push).get("timesDone").asInt()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM routine_runs WHERE routine_id = ?", Integer.class, kept)).isEqualTo(1);
        assertThat(routines(fran, franPersonId).get(0).get("timesDone").asInt()).isEqualTo(1);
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

    @Test
    @DisplayName("a duplicate has its own copy of every routine, this person's weeks of their own, and nothing done")
    void duplicates() throws Exception {
        JsonNode made = make("Strong at Home");
        JsonNode first = made.get("workouts").get(0);
        long own = first.get("routineId").asLong();
        long step = routineById(natePersonId, own).get("exercises").get(0).get("id").asLong();
        Map<String, Object> withTargets = new HashMap<>(row(1, own, first.get("id").asLong()));
        withTargets.put("targets", List.of(Map.of("stepId", step, "targetReps", 7)));
        ok(send(HttpMethod.PUT, nate, program(natePersonId, made),
                program("Strong at Home", 1, withTargets, row(2, made.get("workouts").get(1).get("routineId").asLong()))));
        start(nate, natePersonId, made, Map.of());

        withTargets.remove("id");
        Map<String, Object> body = new HashMap<>(program("Strong at Home (copy)", 1, withTargets, row(2, own)));
        // Another program's routines can't be named by themselves.
        send(HttpMethod.POST, nate, programs(natePersonId), body).andExpect(status().isNotFound());
        body.put("copyOf", made.get("id").asLong());
        JsonNode copy = ok(send(HttpMethod.POST, nate, programs(natePersonId), body));

        assertThat(copy.get("mine").isNull()).isTrue();
        long copied = copy.get("workouts").get(0).get("routineId").asLong();
        assertThat(copied).isNotEqualTo(own).isEqualTo(copy.get("workouts").get(1).get("routineId").asLong());
        JsonNode routine = routineById(natePersonId, copied);
        assertThat(routine.get("listedRoutineId").asLong()).isEqualTo(legs);
        JsonNode target = copy.get("workouts").get(0).get("targets").get(0);
        assertThat(target.get("stepId").asLong()).isEqualTo(routine.get("exercises").get(0).get("id").asLong()).isNotEqualTo(step);
        assertThat(target.get("targetReps").asInt()).isEqualTo(7);

        // Nobody who can't see it can copy it.
        send(HttpMethod.POST, fran, programs(franPersonId), body).andExpect(status().isNotFound());
        send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isNoContent());
        assertThat(texts(open(nate, natePersonId, copy).get("workouts"), "name")).containsExactly("Legs", "Legs");
    }

    // ── While somebody is doing it ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("nobody changes or deletes a routine, or the program it is in, while somebody is doing it")
    void notWhileSomebodyIsDoingIt() throws Exception {
        JsonNode made = make("Strong at Home");
        long own = made.get("workouts").get(0).get("routineId").asLong();
        String key = key();
        doRoutine(nate, natePersonId, key, own, made.get("workouts").get(0).get("id").asLong(), 1);

        String doing = "You're doing Legs now. You can ";
        assertThat(message(send(HttpMethod.PUT, nate, routine(natePersonId, own), steps("Legs")).andExpect(status().isConflict())))
                .isEqualTo(doing + "change it once you've finished.");
        assertThat(message(send(HttpMethod.PUT, nate, program(natePersonId, made), program("Renamed", 1, row(1, legs)))
                .andExpect(status().isConflict()))).isEqualTo(doing + "change the program once you've finished.");
        assertThat(message(send(HttpMethod.DELETE, nate, program(natePersonId, made), null).andExpect(status().isConflict())))
                .isEqualTo(doing + "delete the program once you've finished.");
        // Another routine is nobody's business, nor is the one on the Routines list that this came from.
        ok(send(HttpMethod.PUT, nate, routine(natePersonId, legs), steps("Legs")));

        send(HttpMethod.PUT, nate, "/api/people/" + natePersonId + "/routine-runs/" + key + "/end", Map.of())
                .andExpect(status().isNoContent());
        ok(send(HttpMethod.PUT, nate, program(natePersonId, made), program("Renamed", 1, row(1, legs))));
    }

    @Test
    @DisplayName("somebody else is named, and a workout nobody ended holds nothing once it is over")
    void namesWhoIsDoingIt() throws Exception {
        long sams = routine(nate, samPersonId, "Sam's Day");
        doRoutine(sam, samPersonId, key(), sams, null, null);

        assertThat(refusedDelete(nate, samPersonId, sams))
                .isEqualTo("Sam is doing Legs now. You can delete it once Sam has finished.");

        jdbc.update("UPDATE workout_sessions SET last_activity_at = DATEADD(HOUR, -9, last_activity_at) WHERE person_id = ?", samPersonId);
        send(HttpMethod.DELETE, nate, routine(samPersonId, sams), null).andExpect(status().isNoContent());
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

    private void end(String key) throws Exception {
        send(HttpMethod.PUT, nate, "/api/people/" + natePersonId + "/routine-runs/" + key + "/end", Map.of())
                .andExpect(status().isNoContent());
    }

    private List<Map<String, Object>> historyMonths(long personId) {
        return jdbc.queryForList("SELECT id, CAST(row_version AS BIGINT) AS v FROM workout_sessions WHERE person_id = ? ORDER BY id", personId);
    }

    /** As a program was saved before 2026-12-30: naming the routines on the Routines list, with none of its own. */
    private JsonNode older(JsonNode made) throws Exception {
        long id = made.get("id").asLong();
        for (String table : List.of("program_workout_targets", "program_workout_plan")) {
            jdbc.update("UPDATE t SET routine_step_id = l.id FROM " + table + " t JOIN routine_exercises s ON s.id = t.routine_step_id "
                    + "JOIN routines r ON r.id = s.routine_id JOIN routine_exercises l ON l.routine_id = r.source_routine_id "
                    + "AND l.sort_order = s.sort_order WHERE r.program_id = ?", id);
        }
        jdbc.update("UPDATE w SET routine_id = r.source_routine_id FROM program_workouts w JOIN routines r ON r.id = w.routine_id "
                + "WHERE w.program_id = ?", id);
        jdbc.update("DELETE FROM routines WHERE program_id = ?", id);
        ObjectNode older = made.deepCopy();
        older.get("workouts").forEach(workout -> ((ObjectNode) workout).put("routineId", jdbc.queryForObject(
                "SELECT routine_id FROM program_workouts WHERE id = ?", Long.class, workout.get("id").asLong())));
        return older;
    }

    /** Any of this person's, a program's own included. */
    private JsonNode routineById(long personId, long routineId) throws Exception {
        return StreamSupport.stream(ok(send(HttpMethod.GET, nate, "/api/people/" + personId + "/routines?programs=true", null))
                .spliterator(), false).filter(r -> r.get("id").asLong() == routineId).findFirst().orElseThrow();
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
