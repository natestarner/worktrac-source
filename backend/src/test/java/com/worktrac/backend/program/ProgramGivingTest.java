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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * A trainer starting a program for clients who can't see each other (Nate, 2027-01-01): each gets a copy of their own,
 * and none of them learns about another. Riley trains Casey, who has a login, and Drew, who has none.
 */
@AutoConfigureMockMvc
class ProgramGivingTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ProgramGivingTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String trainer;
    private String client;
    private String trainerEmail;
    private String caseyEmail;
    private long riley;
    private long casey;
    private long drew;
    private JsonNode program;

    @BeforeEach
    void setUpPractice() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        trainerEmail = "giving-riley-" + suffix + "@example.com";
        caseyEmail = "giving-casey-" + suffix + "@example.com";
        JsonNode registered = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, trainerEmail, "Riley");
        trainer = registered.get("token").asText();
        riley = registered.get("person").get("id").asLong();
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", trainerEmail).param("plan", "PRO")).andExpect(status().isNoContent());
        casey = ok(send(HttpMethod.POST, trainer, "/api/people", Map.of("name", "Casey"))).get("id").asLong();
        drew = ok(send(HttpMethod.POST, trainer, "/api/people", Map.of("name", "Drew"))).get("id").asLong();
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                .param("ownerEmail", trainerEmail).param("personName", "Casey")
                .param("memberEmail", caseyEmail).param("password", "password123")).andExpect(status().isNoContent());
        client = ok(send(HttpMethod.POST, null, "/api/auth/login", Map.of("email", caseyEmail, "password", "password123")))
                .get("token").asText();

        long press = ok(send(HttpMethod.POST, trainer, "/api/exercises", Map.of("name", "Zorp Press", "idempotencyKey", UUID.randomUUID().toString()))).get("id").asLong();
        long push = ok(send(HttpMethod.POST, trainer, people(riley) + "/routines", Map.of("name", "Push Day", "exercises",
                List.of(Map.of("exerciseId", press, "targetSetCount", 3, "targetWeight", 185, "targetUnit", "lb", "targetReps", 5)))))
                .get("id").asLong();
        program = ok(send(HttpMethod.POST, trainer, people(riley) + "/programs", Map.of("name", "Strong Base", "timesAround", 1,
                "workouts", List.of(Map.of("week", 1, "routineId", push), Map.of("week", 2, "routineId", push)))));
    }

    @Test
    @DisplayName("each client gets a copy of their own, from the trainer, with the sets and reps and not the trainer's weights")
    void eachGetsTheirOwn() throws Exception {
        start(riley, program, Map.of("personIds", List.of(casey, drew), "trainingDays", 5, "letThemKnow", true));

        JsonNode caseys = only(client, casey);
        JsonNode drews = only(trainer, drew);
        assertThat(List.of(id(caseys), id(drews))).doesNotHaveDuplicates().doesNotContain(id(program));
        for (JsonNode copy : List.of(caseys, drews)) {
            assertThat(copy.get("sourceName").asText()).isEqualTo("Riley");
            assertThat(copy.get("copyOfId").asLong()).isEqualTo(id(program));
            assertThat(copy.get("copyOfVersion").asInt()).isEqualTo(program.get("version").asInt());
            // Given, so no link may carry it on.
            assertThat(copy.get("canShare").asBoolean()).isFalse();
            assertThat(copy.get("family").asBoolean()).isFalse();
            assertThat(copy.get("people")).isEmpty();
            assertThat(copy.get("mine").get("endedAt").isNull()).isTrue();
            assertThat(copy.get("mine").get("trainingDays").asInt()).isEqualTo(5);
            assertThat(copy.get("workouts")).hasSize(2);
        }
        JsonNode step = null;
        for (JsonNode routine : ok(send(HttpMethod.GET, client, people(casey) + "/routines?programs=true", null))) {
            if (routine.get("id").asLong() == caseys.get("workouts").get(0).get("routineId").asLong()) {
                assertThat(routine.get("assignedByName").asText()).isEqualTo("Riley");
                step = routine.get("exercises").get(0);
            }
        }
        assertThat(step).isNotNull();
        assertThat(step.get("plan").toString()).contains("\"setCount\":3", "\"reps\":5");
        assertThat(step.toString()).doesNotContain("185");
        // Not started for the trainer, whose own is as it was.
        assertThat(only(trainer, riley).get("mine").isNull()).isTrue();

        verify(emailService, timeout(5000)).sendProgramAssigned(caseyEmail, "Riley", "Strong Base");
        verify(emailService, after(1000).times(1)).sendProgramAssigned(any(), any(), any());
    }

    @Test
    @DisplayName("a client never sees another, nor the trainer's own, and can't share what they were given")
    void nobodyLearnsAboutAnother() throws Exception {
        start(riley, program, Map.of("personIds", List.of(riley, casey, drew)));

        JsonNode caseys = only(client, casey);
        assertThat(caseys.toString()).doesNotContain("Drew");
        for (long other : List.of(id(program), id(only(trainer, drew)))) {
            send(HttpMethod.POST, client, people(casey) + "/programs/" + other + "/start", Map.of()).andExpect(status().isNotFound());
        }
        send(HttpMethod.POST, client, people(casey) + "/programs/" + id(caseys) + "/share", null).andExpect(status().isConflict());
        // A client can't give one to another either.
        send(HttpMethod.POST, client, people(casey) + "/programs/" + id(caseys) + "/start", Map.of("personIds", List.of(drew)))
                .andExpect(status().isNotFound());
        assertThat(only(trainer, riley).get("mine").get("endedAt").isNull()).isTrue();
    }

    @Test
    @DisplayName("given again, it is the one they have, with their place, until the trainer changes the program")
    void givenAgain() throws Exception {
        start(riley, program, Map.of("personIds", List.of(casey)));
        JsonNode first = only(client, casey);
        send(HttpMethod.POST, client, people(casey) + "/programs/" + id(first) + "/entries", Map.of("key", "k1", "kind", "DONE",
                "lap", 1, "workoutId", first.get("workouts").get(0).get("id").asLong())).andExpect(status().isNoContent());

        start(riley, program, Map.of("personIds", List.of(casey, drew), "startAt", Map.of("lap", 1, "week", 1)));
        JsonNode again = only(client, casey);
        assertThat(id(again)).isEqualTo(id(first));
        assertThat(again.get("mine").get("entries")).hasSize(1);

        ok(send(HttpMethod.PUT, trainer, people(riley) + "/programs/" + id(program), Map.of("name", "Strong Base 2", "timesAround", 1,
                "workouts", List.of(Map.of("week", 1, "id", program.get("workouts").get(0).get("id").asLong(),
                        "routineId", program.get("workouts").get(0).get("routineId").asLong())))));
        start(riley, program, Map.of("personIds", List.of(casey)));
        JsonNode both = ok(send(HttpMethod.GET, client, people(casey) + "/programs", null));
        assertThat(both).hasSize(2);
        assertThat(both.get(0).get("name").asText()).isEqualTo("Strong Base 2");
        assertThat(both.get(0).get("mine").get("endedAt").isNull()).isTrue();
        assertThat(both.get(1).get("mine").get("endedAt").isNull()).isFalse();
        verify(emailService, after(500).never()).sendProgramAssigned(any(), any(), any());
    }

    @Test
    @DisplayName("who stopped it partway and is carrying on keeps their place and their days, beside one who begins")
    void carriesOnAfterStopping() throws Exception {
        start(riley, program, Map.of("personIds", List.of(casey), "trainingDays", 5));
        JsonNode first = only(client, casey);
        String mine = people(casey) + "/programs/" + id(first);
        send(HttpMethod.POST, client, mine + "/entries", Map.of("key", UUID.randomUUID().toString(), "kind", "DONE", "lap", 1,
                "workoutId", first.get("workouts").get(0).get("id").asLong())).andExpect(status().isNoContent());
        send(HttpMethod.POST, client, mine + "/stop", null).andExpect(status().is2xxSuccessful());

        start(riley, program, Map.of("personIds", List.of(casey, drew), "carryingOn", List.of(casey),
                "startAt", Map.of("lap", 1, "week", 2)));
        JsonNode back = only(client, casey).get("mine");
        assertThat(back.get("endedAt").isNull()).isTrue();
        assertThat(back.get("trainingDays").asInt()).isEqualTo(5);
        assertThat(back.get("entries")).hasSize(1);
        assertThat(back.get("entries").get(0).get("kind").asText()).isEqualTo("DONE");
        assertThat(only(trainer, drew).get("mine").get("entries").get(0).get("kind").asText()).isEqualTo("GO_TO");

        // An app from before this names nobody, and starts them where it says, as it always has.
        send(HttpMethod.POST, client, mine + "/stop", null).andExpect(status().is2xxSuccessful());
        start(riley, program, Map.of("personIds", List.of(casey), "startAt", Map.of("lap", 1, "week", 2)));
        assertThat(only(client, casey).get("mine").get("entries")).hasSize(2);
    }

    @Test
    @DisplayName("giving it to yourself too says it is from nobody")
    void notFromYourself() throws Exception {
        start(casey, givenTo(casey), Map.of("personIds", List.of(riley)));
        for (JsonNode own : ok(send(HttpMethod.GET, trainer, people(riley) + "/programs", null))) {
            assertThat(own.get("sourceName").isNull()).isTrue();
        }
    }

    private JsonNode givenTo(long personId) throws Exception {
        start(riley, program, Map.of("personIds", List.of(personId)));
        return only(trainer, personId);
    }

    @Test
    @DisplayName("one client's program given to another says it is from the trainer, never whose it was")
    void fromTheTrainer() throws Exception {
        start(riley, program, Map.of("personIds", List.of(casey)));
        start(casey, only(trainer, casey), Map.of("personIds", List.of(drew)));
        assertThat(only(trainer, drew).get("sourceName").asText()).isEqualTo("Riley");
        assertThat(only(trainer, drew).toString()).doesNotContain("Casey");
    }

    @Test
    @DisplayName("an assistant starts a client on the trainer's program, which stays as it was, and nobody they can't write for")
    void fromTheAssistant() throws Exception {
        String email = "giving-jordan-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        long jordan = ok(send(HttpMethod.POST, trainer, "/api/people", Map.of("name", "Jordan"))).get("id").asLong();
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                .param("ownerEmail", trainerEmail).param("personName", "Jordan")
                .param("memberEmail", email).param("password", "password123")).andExpect(status().isNoContent());
        send(HttpMethod.PUT, trainer, "/api/account/logins/" + jordan + "/role", Map.of("role", "MANAGER")).andExpect(status().is2xxSuccessful());
        String assistant = ok(send(HttpMethod.POST, null, "/api/auth/login", Map.of("email", email, "password", "password123")))
                .get("token").asText();
        JsonNode before = only(trainer, riley);
        String start = people(riley) + "/programs/" + id(program) + "/start";

        ok(send(HttpMethod.POST, assistant, start, Map.of("personIds", List.of(casey, jordan))));
        assertThat(only(client, casey).get("copyOfId").asLong()).isEqualTo(id(program));
        // From whoever gives it, as anything else an assistant gives.
        assertThat(only(client, casey).get("sourceName").asText()).isEqualTo("Jordan");
        assertThat(only(assistant, jordan).get("mine").get("endedAt").isNull()).isTrue();

        // Not the trainer, alone, among others or by naming nobody: and then nobody is started.
        for (Map<String, Object> body : List.<Map<String, Object>>of(Map.of("personIds", List.of(riley)), Map.of("personIds", List.of(drew, riley)), Map.of())) {
            send(HttpMethod.POST, assistant, start, body).andExpect(status().isForbidden());
        }
        assertThat(ok(send(HttpMethod.GET, trainer, people(drew) + "/programs", null))).isEmpty();
        // The program itself stays the trainer's.
        send(HttpMethod.DELETE, assistant, people(riley) + "/programs/" + id(program), null).andExpect(status().isForbidden());
        send(HttpMethod.POST, client, start, Map.of("personIds", List.of(casey))).andExpect(status().isNotFound());
        assertThat(only(trainer, riley)).isEqualTo(before);
    }

    private void start(long personId, JsonNode which, Map<String, Object> body) throws Exception {
        ok(send(HttpMethod.POST, trainer, people(personId) + "/programs/" + id(which) + "/start", body));
    }

    private JsonNode only(String token, long personId) throws Exception {
        JsonNode programs = ok(send(HttpMethod.GET, token, people(personId) + "/programs", null));
        assertThat(programs).hasSize(1);
        return programs.get(0);
    }

    private static long id(JsonNode node) {
        return node.get("id").asLong();
    }

    private static String people(long personId) {
        return "/api/people/" + personId;
    }

    private JsonNode ok(ResultActions actions) throws Exception {
        var answer = actions.andReturn().getResponse();
        assertThat(answer.getStatus()).as(answer.getContentAsString()).isBetween(200, 299);
        return objectMapper.readTree(answer.getContentAsString());
    }

    private ResultActions send(HttpMethod method, String token, String path, Object body) throws Exception {
        var request = request(method, path).contentType(MediaType.APPLICATION_JSON);
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return mockMvc.perform(body == null ? request : request.content(objectMapper.writeValueAsString(body)));
    }
}
