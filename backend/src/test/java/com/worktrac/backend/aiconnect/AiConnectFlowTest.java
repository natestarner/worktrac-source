package com.worktrac.backend.aiconnect;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.EmailTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executor;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;

/**
 * The AI connector end to end, through the real endpoints: register, authorize, consent, code,
 * tokens, /mcp tool calls, refresh, revoke. Each test names the rule it pins.
 *
 * <p>The household: Nate (owner), Leo (a child with no login), Sam (a member login).
 */
@AutoConfigureMockMvc
class AiConnectFlowTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";
    private static final String CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
    private static final String GROK_CALLBACK = "https://grok.com/connectors-oauth-exchange-code/";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, AiConnectFlowTest.class);
        // Small enough to reach per app; every other test signs in once per freshly registered app.
        registry.add("app.ai-connect.authorizations-per-client-per-hour", () -> "3");
        // Every test registers its own app from the one MockMvc address, so the per-IP caps are lifted.
        registry.add("app.ai-connect.registrations-per-ip-per-hour", () -> "1000");
        registry.add("app.ai-connect.authorizations-per-ip-per-hour", () -> "1000");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    @Autowired
    private AiConnectStore store;

    @Autowired
    @Qualifier("emailTaskExecutor")
    private Executor emailTaskExecutor;

    @Autowired
    private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String ownerEmail;
    private String ownerToken;
    private String samToken;
    private long natePersonId;
    private long leoPersonId;
    private long samPersonId;

    @BeforeEach
    void setUpHousehold() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "ai-owner-" + suffix + "@example.com";
        ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate")
                .get("token").asText();
        JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(ownerToken)))
                .andExpect(status().isOk()));
        natePersonId = me.get("people").get(0).get("id").asLong();
        setPlan("PLUS");
        leoPersonId = addPerson("Leo");
        samPersonId = addPerson("Sam");
        samToken = memberLogin("Sam", "ai-sam-" + suffix + "@example.com");
    }

    // No email from one test may land in the next one's verifications (backend-tests.md).
    @AfterEach
    void drainEmails() {
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
    }

    // ── Discovery ─────────────────────────────────────────────────────────────────────────────

    @Test
    void mcpWithoutATokenAnswers401PointingAtTheMetadata() throws Exception {
        mockMvc.perform(mcp(null, "tools/list", Map.of()))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate",
                        org.hamcrest.Matchers.containsString("/.well-known/oauth-protected-resource/mcp")));
        JsonNode resource = json(mockMvc.perform(get("/.well-known/oauth-protected-resource/mcp"))
                .andExpect(status().isOk()));
        assertThat(resource.get("resource").asText()).endsWith("/mcp");
        JsonNode server = json(mockMvc.perform(get("/.well-known/oauth-authorization-server"))
                .andExpect(status().isOk()));
        assertThat(server.get("code_challenge_methods_supported").toString()).isEqualTo("[\"S256\"]");
        assertThat(server.get("token_endpoint_auth_methods_supported").toString()).isEqualTo("[\"none\"]");
    }

    // ── Registration: Claude, ChatGPT and Grok only ───────────────────────────────────────────

    @Test
    void registrationRefusesACallbackThatIsNotClaudesOrChatGpts() throws Exception {
        JsonNode refused = json(register(List.of("https://evil.example/callback")).andExpect(status().isBadRequest()));
        assertThat(refused.get("error").asText()).isEqualTo("invalid_redirect_uri");
        // Claude Code's loopback callback, on the person's own computer, is allowed.
        register(List.of("http://localhost:53682/callback")).andExpect(status().isCreated());
    }

    // Grok's web app registers its published callback exactly (docs.x.com/tools/mcp: "Grok (web)").
    // Anything near it -- no trailing slash, another grok.com path, a subdomain, http -- is not it.
    @Test
    void grokRegistersWithItsExactCallbackAndIsNamedGrok() throws Exception {
        String clientId = json(register(List.of(GROK_CALLBACK)).andExpect(status().isCreated()))
                .get("client_id").asText();
        for (String nearMiss : List.of("https://grok.com/connectors-oauth-exchange-code",
                "https://grok.com/evil-callback/", "https://evil.grok.com/connectors-oauth-exchange-code/",
                "http://grok.com/connectors-oauth-exchange-code/")) {
            register(List.of(nearMiss)).andExpect(status().isBadRequest());
        }

        Pkce pkce = new Pkce();
        MvcResult result = mockMvc.perform(get("/oauth/authorize")
                        .param("response_type", "code").param("client_id", clientId)
                        .param("redirect_uri", GROK_CALLBACK)
                        .param("code_challenge", pkce.challenge).param("code_challenge_method", "S256"))
                .andExpect(status().isFound()).andReturn();
        String key = query(result.getResponse().getHeader("Location")).get("request");
        JsonNode details = json(postJson(ownerToken, "/api/ai-connect/requests/lookup", Map.of("request", key))
                .andExpect(status().isOk()));
        assertThat(details.get("appName").asText()).isEqualTo("Grok");
        assertThat(details.get("appKind").asText()).isEqualTo("grok");
    }

    @Test
    void aLoopbackCallbackMatchesOnAnyPort() throws Exception {
        String clientId = json(register(List.of("http://127.0.0.1:5000/callback"))).get("client_id").asText();
        Pkce pkce = new Pkce();
        MvcResult result = mockMvc.perform(get("/oauth/authorize")
                        .param("response_type", "code").param("client_id", clientId)
                        .param("redirect_uri", "http://127.0.0.1:61234/callback")
                        .param("code_challenge", pkce.challenge).param("code_challenge_method", "S256"))
                .andExpect(status().isFound()).andReturn();
        assertThat(result.getResponse().getHeader("Location")).contains("/connect?request=");
    }

    // Security review, 2026-12-01: label by the callback in use, not by everything registered.
    @Test
    void anAppReturningToThisComputerIsLabelledSoEvenIfItAlsoRegisteredClaudesCallback() throws Exception {
        String clientId = json(register(List.of(CLAUDE_CALLBACK, "http://127.0.0.1:5000/callback")))
                .get("client_id").asText();
        Pkce pkce = new Pkce();
        MvcResult result = mockMvc.perform(get("/oauth/authorize")
                        .param("response_type", "code").param("client_id", clientId)
                        .param("redirect_uri", "http://127.0.0.1:5000/callback")
                        .param("code_challenge", pkce.challenge).param("code_challenge_method", "S256"))
                .andExpect(status().isFound()).andReturn();
        String key = query(result.getResponse().getHeader("Location")).get("request");
        JsonNode details = json(postJson(ownerToken, "/api/ai-connect/requests/lookup", Map.of("request", key))
                .andExpect(status().isOk()));
        assertThat(details.get("appName").asText()).isEqualTo("Claude (on this computer)");
        assertThat(details.get("appKind").asText()).isEqualTo("local");
    }

    // ── The whole flow ────────────────────────────────────────────────────────────────────────

    @Test
    void theOwnerConnectsClaudeAndItReadsOnlyThePeopleChosen() throws Exception {
        long exerciseId = createExercise("Zorp Press");
        logSet(natePersonId, exerciseId, 100, 5);
        logSet(natePersonId, exerciseId, 110, 3);
        logSet(samPersonId, exerciseId, 60, 8);

        Tokens tokens = connect(ownerToken, List.of(natePersonId, leoPersonId));

        JsonNode tools = json(mockMvc.perform(mcp(tokens.access, "tools/list", Map.of())).andExpect(status().isOk()));
        assertThat(tools.at("/result/tools")).hasSize(9);
        for (JsonNode tool : tools.at("/result/tools")) {
            assertThat(tool.at("/annotations/readOnlyHint").asBoolean()).as(tool.get("name").asText()).isTrue();
            assertThat(tool.at("/annotations/destructiveHint").asBoolean()).isFalse();
            assertThat(tool.at("/annotations/openWorldHint").asBoolean()).isFalse();
            assertThat(tool.get("title").asText()).isNotBlank();
        }

        JsonNode household = callTool(tokens.access, "get_household", Map.of());
        assertThat(household.at("/result/isError").asBoolean()).isFalse();
        List<String> names = new java.util.ArrayList<>();
        household.at("/result/structuredContent/people").forEach(p -> names.add(p.get("name").asText()));
        assertThat(names).containsExactlyInAnyOrder("Nate", "Leo");

        JsonNode stats = callTool(tokens.access, "query_training_stats", Map.of(
                "exercise_names", List.of("Zorp Press"), "measures", List.of("heaviest_weight", "sets"),
                "group_by", List.of("person")));
        JsonNode rows = stats.at("/result/structuredContent/rows");
        assertThat(rows).hasSize(1);
        assertThat(rows.get(0).get("person").asText()).isEqualTo("Nate");
        assertThat(rows.get(0).get("heaviest_weight").decimalValue()).isEqualByComparingTo("110.0");
        assertThat(rows.get(0).get("sets").asInt()).isEqualTo(2);

        // Sam was not chosen: asking for him is refused as a tool result, not an HTTP error.
        JsonNode refused = callTool(tokens.access, "list_routines", Map.of("person", samPersonId));
        assertThat(refused.at("/result/isError").asBoolean()).isTrue();
        assertThat(refused.at("/result/content/0/text").asText()).contains("isn't shared");
    }

    // Asking for "RDL" over days it wasn't done answered rows: [] with no hint whether the name
    // matched anything (2026-12-02), so the AI guessed. The answer now names the match.
    @Test
    void anEmptyStatsAnswerSaysWhichExerciseTheNameMatched() throws Exception {
        long exerciseId = createExercise("Zorp Press");
        logSet(natePersonId, exerciseId, 100, 5);
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode empty = callTool(tokens.access, "query_training_stats", Map.of(
                "exercise_names", List.of("zorp press"), "from", "2000-01-01", "to", "2000-01-31"))
                .at("/result/structuredContent");
        assertThat(empty.get("rows")).isEmpty();
        assertThat(empty.get("matched_exercises")).hasSize(1);
        assertThat(empty.at("/matched_exercises/0").asText()).isEqualTo("Zorp Press");
        assertThat(empty.get("note").asText()).startsWith("Matched Zorp Press; no sets of it match");

        // An answer with rows still names the match, and carries no note.
        JsonNode found = callTool(tokens.access, "query_training_stats", Map.of(
                "exercise_ids", List.of(exerciseId))).at("/result/structuredContent");
        assertThat(found.get("rows")).hasSize(1);
        assertThat(found.at("/matched_exercises/0").asText()).isEqualTo("Zorp Press");
        assertThat(found.has("note")).isFalse();

        // An id that names no exercise is refused rather than answered with nothing.
        JsonNode unknown = callTool(tokens.access, "query_training_stats", Map.of("exercise_ids", List.of(987654321L)));
        assertThat(unknown.at("/result/isError").asBoolean()).isTrue();
        assertThat(unknown.at("/result/content/0/text").asText()).contains("No exercise with id 987654321");
    }

    // The totals an AI reads are the ones the app shows: a warm-up (V195) is a workout and nothing more.
    @Test
    void trainingStatsLeaveWarmUpsOutAsTheAppDoes() throws Exception {
        long exerciseId = createExercise("Zorp Press");
        logSet(natePersonId, exerciseId, 200, 1);
        jdbcTemplate.update("UPDATE workout_sets SET warmup = 1 WHERE exercise_id = ?", exerciseId);
        logSet(natePersonId, exerciseId, 110, 5);
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode row = callTool(tokens.access, "query_training_stats", Map.of(
                "exercise_names", List.of("Zorp Press"), "measures", List.of("heaviest_weight", "sets", "workouts"),
                "group_by", List.of("person"))).at("/result/structuredContent/rows/0");
        assertThat(row.get("heaviest_weight").decimalValue()).isEqualByComparingTo("110");
        assertThat(row.get("sets").asInt()).isEqualTo(1);
        assertThat(row.get("workouts").asInt()).isEqualTo(1);
    }

    // "12 of your sets count as unspecified" left the AI unable to say WHICH exercises had no muscles
    // set (2026-12-02). Grouping or filtering by muscle now names them.
    @Test
    void statsByMuscleNameTheExercisesThatHaveNoMusclesSet() throws Exception {
        long exerciseId = createExercise("Zorp Fly");
        logSet(natePersonId, exerciseId, 20, 12);
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode grouped = callTool(tokens.access, "query_training_stats", Map.of(
                "group_by", List.of("muscle_group"))).at("/result/structuredContent");
        assertThat(grouped.at("/rows/0/muscle_group").asText()).isEqualTo("unspecified");
        assertThat(grouped.get("exercises_without_muscles")).hasSize(1);
        assertThat(grouped.at("/exercises_without_muscles/0").asText()).isEqualTo("Zorp Fly");

        JsonNode filtered = callTool(tokens.access, "query_training_stats", Map.of(
                "muscle_groups", List.of("chest"))).at("/result/structuredContent");
        assertThat(filtered.get("rows")).isEmpty();
        assertThat(filtered.at("/exercises_without_muscles/0").asText()).isEqualTo("Zorp Fly");
        assertThat(filtered.get("note").asText()).isEqualTo("No sets match these filters.");

        // Not asked about muscles: nothing to say about them.
        JsonNode plain = callTool(tokens.access, "query_training_stats", Map.of()).at("/result/structuredContent");
        assertThat(plain.has("exercises_without_muscles")).isFalse();
    }

    // A search is a few words. An unbounded one matched every word against all the help text, so a
    // call carrying a huge string of distinct words held a request thread; it is read up to a cap.
    @Test
    void anOversizedHelpSearchIsReadOnlyUpToItsCap() throws Exception {
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        StringBuilder huge = new StringBuilder("estimated 1RM");
        for (int i = 0; i < 20_000; i++) huge.append(" w").append(i);

        JsonNode answer = callTool(tokens.access, "get_help", Map.of("search", huge.toString()));
        assertThat(answer.at("/result/isError").asBoolean()).isFalse();
        JsonNode content = answer.at("/result/structuredContent");
        // The words inside the cap still find their sections...
        assertThat(content.get("results").size()).isGreaterThan(0);
        // ...the search is not echoed back whole, and the answer says it was cut.
        assertThat(content.get("search").asText().length()).isLessThanOrEqualTo(AiHelpLibrary.MAX_SEARCH_CHARS + 1);
        assertThat(content.get("note").asText()).startsWith("Only the first");
    }

    // The cap must not cut a person's question passed along whole, filler words and all: the
    // subject is often at the END. A 20-word cap dropped exactly this one's last words.
    @Test
    void aLongNaturalQuestionIsSearchedToItsLastWord() throws Exception {
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        String question = "My son logged his sets in the basement yesterday with no signal at all and now when "
                + "he opens the app on his phone his numbers look different from what his coach told him, so how "
                + "exactly does Huddle work out the Epley estimate";

        JsonNode content = callTool(tokens.access, "get_help", Map.of("search", question))
                .at("/result/structuredContent");
        List<String> ids = new java.util.ArrayList<>();
        content.get("results").forEach(r -> ids.add(r.get("id").asText()));
        assertThat(ids).contains("prs");
        // ...and its lines are the ones about the subject, not the first that mention a filler word.
        List<String> lines = new java.util.ArrayList<>();
        content.get("results").forEach(r -> {
            if ("prs".equals(r.get("id").asText())) r.get("matching_lines").forEach(l -> lines.add(l.asText()));
        });
        assertThat(lines).anyMatch(line -> line.toLowerCase(java.util.Locale.ROOT).contains("epley"));
        assertThat(content.get("note").asText()).doesNotStartWith("Only the first");
    }

    @Test
    void getHelpAnswersFromTheHandbookAndSafetyPagesWithoutReadingTraining() throws Exception {
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode list = callTool(tokens.access, "get_help", Map.of());
        JsonNode sections = list.at("/result/structuredContent/sections");
        assertThat(sections.size()).isGreaterThan(20);
        List<String> ids = new java.util.ArrayList<>();
        sections.forEach(s -> ids.add(s.get("id").asText()));
        assertThat(ids).contains("prs", "ai", "family-safety-who-sees-what", "privacy-if-you-connect-an-ai-app");

        JsonNode prs = callTool(tokens.access, "get_help", Map.of("section", "prs"));
        assertThat(prs.at("/result/structuredContent/text").asText()).contains("12 reps");
        assertThat(prs.at("/result/structuredContent/link").asText()).endsWith("/app/help#prs");

        JsonNode search = callTool(tokens.access, "get_help", Map.of("search", "estimated 1RM"));
        assertThat(search.at("/result/structuredContent/results")).isNotEmpty();

        JsonNode unknown = callTool(tokens.access, "get_help", Map.of("section", "nope"));
        assertThat(unknown.at("/result/isError").asBoolean()).isTrue();
    }

    // Imported workouts share a start time (midday). Paging must not skip one at that instant.
    @Test
    void historyPagingNeverSkipsAWorkoutThatSharesItsStartTime() throws Exception {
        long exerciseId = createExercise("Zorp Row");
        String noon = java.time.LocalDate.now().minusDays(3).atTime(12, 0).toInstant(java.time.ZoneOffset.UTC).toString();
        for (long person : List.of(natePersonId, leoPersonId)) {
            long session = json(postJson(ownerToken, "/api/people/" + person + "/sessions", Map.of("startedAt", noon))
                    .andExpect(status().is2xxSuccessful())).get("id").asLong();
            postJson(ownerToken, "/api/sessions/" + session + "/sets",
                    Map.of("exerciseId", exerciseId, "weight", 50, "reps", 5)).andExpect(status().is2xxSuccessful());
        }
        Tokens tokens = connect(ownerToken, List.of(natePersonId, leoPersonId));
        JsonNode first = callTool(tokens.access, "get_workout_history", Map.of("limit", 1, "time_zone", "UTC"));
        JsonNode firstPage = first.at("/result/structuredContent");
        assertThat(firstPage.get("workouts")).hasSize(1);
        String cursor = firstPage.get("next_cursor").asText();
        JsonNode second = callTool(tokens.access, "get_workout_history",
                Map.of("limit", 1, "time_zone", "UTC", "cursor", cursor)).at("/result/structuredContent");
        assertThat(second.get("workouts")).hasSize(1);
        assertThat(second.at("/workouts/0/person").asText())
                .isNotEqualTo(firstPage.at("/workouts/0/person").asText());
    }

    // Every sign-in request writes a row with nobody signed in, so one app's requests are capped.
    // Another app is unaffected: the cap is per client_id (and per IP, see AiConnectRateLimiterTest).
    @Test
    void signInRequestsForOneAppAreCappedPerHour() throws Exception {
        String clientId = json(register(List.of(CLAUDE_CALLBACK))).get("client_id").asText();
        Pkce pkce = new Pkce();
        var request = get("/oauth/authorize")
                .param("response_type", "code").param("client_id", clientId)
                .param("redirect_uri", CLAUDE_CALLBACK).param("state", "xyz")
                .param("code_challenge", pkce.challenge).param("code_challenge_method", "S256");
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(request).andExpect(status().isFound());
        }
        MvcResult refused = mockMvc.perform(request).andExpect(status().isTooManyRequests()).andReturn();
        assertThat(refused.getResponse().getContentType()).startsWith("text/html");
        assertThat(refused.getResponse().getContentAsString()).contains("Too many tries");
        assertThat(requestRows(clientId)).isEqualTo(3);

        assertThat(authorize().requestKey).isNotBlank();
    }

    private int requestRows(String clientId) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM ai_authorization_requests WHERE client_id = ?", Integer.class, clientId);
        return count == null ? 0 : count;
    }

    // ── The four read tools the flow above does not reach ─────────────────────────────────────

    // "What are my PRs?" sends no `since`, the usual case. It used to throw (isBefore(null)) and the
    // app was told "Huddle couldn't read that just now" instead of getting the records.
    @Test
    void personalRecordsAnswerWithoutASinceDateAndFilterWithOne() throws Exception {
        long exerciseId = createExercise("Zorp Curl");
        logSet(natePersonId, exerciseId, 40, 10);
        logSet(natePersonId, exerciseId, 45, 8);
        logSet(samPersonId, exerciseId, 30, 12);
        Tokens tokens = connect(ownerToken, List.of(natePersonId, leoPersonId));

        JsonNode all = callTool(tokens.access, "get_personal_records", Map.of());
        assertThat(all.at("/result/isError").asBoolean()).isFalse();
        JsonNode records = all.at("/result/structuredContent/records");
        assertThat(records).hasSize(1);
        JsonNode record = records.get(0);
        assertThat(record.get("person").asText()).isEqualTo("Nate");
        assertThat(record.get("exercise").asText()).isEqualTo("Zorp Curl");
        assertThat(record.at("/heaviest_weight/value").decimalValue()).isEqualByComparingTo("45");
        assertThat(record.at("/heaviest_weight/unit").asText()).isEqualTo("lb");
        assertThat(record.at("/best_session_volume/unit").asText()).isEqualTo("lb");
        assertThat(record.at("/most_reps/unit").asText()).isEqualTo("reps");
        assertThat(all.at("/result/structuredContent/unit").asText()).isEqualTo("lb");
        String setOn = record.at("/best_set/date").asText();
        assertThat(setOn).isNotBlank();

        // `since` is inclusive, so the day the records were set keeps them and the next day drops them.
        assertThat(callTool(tokens.access, "get_personal_records", Map.of("since", setOn))
                .at("/result/structuredContent/records")).hasSize(1);
        String dayAfter = java.time.LocalDate.parse(setOn).plusDays(1).toString();
        assertThat(callTool(tokens.access, "get_personal_records", Map.of("since", dayAfter))
                .at("/result/structuredContent/records")).isEmpty();
        assertThat(callTool(tokens.access, "get_personal_records", Map.of("exercise_name", "nothing like it"))
                .at("/result/structuredContent/records")).isEmpty();

        JsonNode refused = callTool(tokens.access, "get_personal_records", Map.of("people", List.of(samPersonId)));
        assertThat(refused.at("/result/isError").asBoolean()).isTrue();
    }

    // The PRs board holds its measures in pounds. A kg household was sent those pound values with no
    // unit, and the AI read them as kilograms. Every weight now comes back in the household's unit.
    @Test
    void personalRecordsAnswerInAKgHouseholdsUnit() throws Exception {
        long exerciseId = createExercise("Zorp Row");
        logSet(natePersonId, exerciseId, 45, 8);
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/account/default-unit")
                        .header("Authorization", bearer(ownerToken)).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("defaultUnit", "kg"))))
                .andExpect(status().isOk());
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode answer = callTool(tokens.access, "get_personal_records", Map.of()).at("/result/structuredContent");
        assertThat(answer.get("unit").asText()).isEqualTo("kg");
        JsonNode record = answer.at("/records/0");
        // 45 lb = 20.4 kg; a session of 45 lb x 8 = 360 lb = 163.3 kg.
        assertThat(record.at("/heaviest_weight/value").decimalValue()).isEqualByComparingTo("20.4");
        assertThat(record.at("/heaviest_weight/unit").asText()).isEqualTo("kg");
        assertThat(record.at("/best_session_volume/value").decimalValue()).isEqualByComparingTo("163.3");
        assertThat(record.at("/best_session_volume/unit").asText()).isEqualTo("kg");
        // A count is not a weight: passed through, labelled.
        assertThat(record.at("/most_reps/value").asInt()).isEqualTo(8);
        assertThat(record.at("/most_reps/unit").asText()).isEqualTo("reps");
    }

    // An id the AI repeats is read once. Kept twice, every total summed that person's sets twice.
    @Test
    void aPersonNamedTwiceIsCountedOnce() throws Exception {
        long exerciseId = createExercise("Zorp Dip");
        logSet(natePersonId, exerciseId, 0, 10);
        logSet(natePersonId, exerciseId, 0, 9);
        Tokens tokens = connect(ownerToken, List.of(natePersonId, leoPersonId));

        JsonNode stats = callTool(tokens.access, "query_training_stats", Map.of(
                "people", List.of(natePersonId, natePersonId), "exercise_names", List.of("Zorp Dip"),
                "measures", List.of("sets")));
        assertThat(stats.at("/result/isError").asBoolean()).isFalse();
        assertThat(stats.at("/result/structuredContent/rows/0/sets").asInt()).isEqualTo(2);

        JsonNode records = callTool(tokens.access, "get_personal_records",
                Map.of("people", List.of(natePersonId, natePersonId))).at("/result/structuredContent/records");
        assertThat(records).hasSize(1);
    }

    @Test
    void exerciseDetailReadsTheLastWorkoutTheNoteAndTheFavourite() throws Exception {
        long exerciseId = createExercise("Zorp Squat");
        logSet(natePersonId, exerciseId, 135, 5);
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/people/" + natePersonId + "/exercises/" + exerciseId + "/favorite")
                        .header("Authorization", bearer(ownerToken)))
                .andExpect(status().isOk());
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/people/" + natePersonId + "/exercises/" + exerciseId + "/note")
                        .header("Authorization", bearer(ownerToken)).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("note", "Belt on"))))
                .andExpect(status().isOk());
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode byName = callTool(tokens.access, "get_exercise_detail",
                Map.of("person", natePersonId, "exercise_name", "zorp squat")).at("/result/structuredContent");
        assertThat(byName.at("/exercise/id").asLong()).isEqualTo(exerciseId);
        assertThat(byName.at("/exercise/household_exercise").asBoolean()).isTrue();
        assertThat(byName.at("/last_workout/sets")).hasSize(1);
        assertThat(byName.at("/best_set/weight").decimalValue()).isEqualByComparingTo("135");
        assertThat(byName.get("favourite").asBoolean()).isTrue();
        assertThat(byName.get("standing_note").asText()).isEqualTo("Belt on");

        JsonNode byId = callTool(tokens.access, "get_exercise_detail",
                Map.of("person", natePersonId, "exercise_id", exerciseId)).at("/result/structuredContent");
        assertThat(byId.at("/exercise/name").asText()).isEqualTo("Zorp Squat");

        assertThat(callTool(tokens.access, "get_exercise_detail", Map.of("person", natePersonId))
                .at("/result/isError").asBoolean()).isTrue();
        assertThat(callTool(tokens.access, "get_exercise_detail",
                Map.of("person", natePersonId, "exercise_name", "no such zorp")).at("/result/isError").asBoolean()).isTrue();
        assertThat(callTool(tokens.access, "get_exercise_detail",
                Map.of("person", samPersonId, "exercise_id", exerciseId)).at("/result/isError").asBoolean()).isTrue();
    }

    // Kept out while the Claude directory's review is open (2026-12-28): what a household links to is not Huddle's.
    @Test
    void aHouseholdsOwnHowToVideoIsNeverSent() throws Exception {
        long own = createExercise("Zorp Lunge");
        long library = jdbcTemplate.queryForObject("SELECT TOP(1) id FROM exercises WHERE account_id IS NULL ORDER BY id", Long.class);
        jdbcTemplate.update("DELETE FROM exercise_videos WHERE exercise_id IN (?, ?)", own, library);
        for (long exerciseId : List.of(own, library)) {
            jdbcTemplate.update("INSERT INTO exercise_videos (exercise_id, provider, video_id, source_label) VALUES (?, 'youtube', 'aqz-KE-bpKQ', 'Jess Moreno')",
                    exerciseId);
        }
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        String theirs = callTool(tokens.access, "get_exercise_detail", Map.of("person", natePersonId, "exercise_id", own)).toString();
        assertThat(theirs).contains("Zorp Lunge").doesNotContain("aqz-KE-bpKQ", "Jess Moreno");
        assertThat(callTool(tokens.access, "search_exercises", Map.of("text", "Zorp Lunge")).toString())
                .contains("Zorp Lunge").doesNotContain("aqz-KE-bpKQ");
        assertThat(callTool(tokens.access, "get_exercise_detail", Map.of("person", natePersonId, "exercise_id", library)).toString())
                .contains("aqz-KE-bpKQ");
    }

    @Test
    void searchFindsByNameAndNarrowsToAPersonsFavourites() throws Exception {
        long liked = createExercise("Zorp Fly");
        createExercise("Zorp Raise");
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/people/" + natePersonId + "/exercises/" + liked + "/favorite")
                        .header("Authorization", bearer(ownerToken)))
                .andExpect(status().isOk());
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode byText = callTool(tokens.access, "search_exercises", Map.of("text", "zorp"))
                .at("/result/structuredContent/exercises");
        List<String> names = new java.util.ArrayList<>();
        byText.forEach(e -> names.add(e.get("name").asText()));
        assertThat(names).containsExactlyInAnyOrder("Zorp Fly", "Zorp Raise");

        JsonNode favourites = callTool(tokens.access, "search_exercises",
                Map.of("person", natePersonId, "favourites_only", true)).at("/result/structuredContent/exercises");
        assertThat(favourites).hasSize(1);
        assertThat(favourites.get(0).get("id").asLong()).isEqualTo(liked);

        assertThat(callTool(tokens.access, "search_exercises", Map.of("text", "zorp", "limit", 1))
                .at("/result/structuredContent/exercises")).hasSize(1);
        // Favourites are a person's, so asking for them names one -- and only a shared one.
        assertThat(callTool(tokens.access, "search_exercises", Map.of("favourites_only", true))
                .at("/result/isError").asBoolean()).isTrue();
        assertThat(callTool(tokens.access, "search_exercises", Map.of("person", samPersonId, "favourites_only", true))
                .at("/result/isError").asBoolean()).isTrue();
    }

    @Test
    void exerciseNamesAreFoundTheWayTheAppsSearchFindsThem() throws Exception {
        // The words a person says, not the name's exact order: the app's search finds this, and the
        // AI's used to look for the whole phrase and find nothing (ExerciseSearch).
        long backSquat = createExercise("Zorp Barbell Back Squat");
        long squat = createExercise("Zorp Squat");
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode found = callTool(tokens.access, "search_exercises", Map.of("text", "zorp barbell squat"))
                .at("/result/structuredContent/exercises");
        assertThat(found).hasSize(1);
        assertThat(found.get(0).get("id").asLong()).isEqualTo(backSquat);

        // Ranked like the app (starts with it first), so a limit keeps the best match.
        JsonNode best = callTool(tokens.access, "search_exercises", Map.of("text", "zorp squat", "limit", 1))
                .at("/result/structuredContent/exercises");
        assertThat(best.get(0).get("id").asLong()).isEqualTo(squat);

        assertThat(callTool(tokens.access, "get_exercise_detail",
                Map.of("person", natePersonId, "exercise_name", "squat barbell zorp"))
                .at("/result/structuredContent/exercise/id").asLong()).isEqualTo(backSquat);
    }

    @Test
    void aFavouredLibraryExerciseStaysInFavouritesBesideTheHouseholdsOwnTwin() throws Exception {
        // The household's own timed "Romanian Deadlift" beside the library's. A search shows theirs
        // (the app's search hides the twin), but a person's favourites list what THEY chose.
        long library = 0;
        for (JsonNode e : json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer(ownerToken)))
                .andExpect(status().isOk()))) {
            if (e.get("isGlobal").asBoolean() && "Romanian Deadlift".equals(e.get("name").asText())) {
                library = e.get("id").asLong();
            }
        }
        assertThat(library).isNotZero();
        long own = json(postJson(ownerToken, "/api/exercises",
                Map.of("name", "Romanian Deadlift", "trackingType", "duration")).andExpect(status().isOk()))
                .get("id").asLong();
        assertThat(own).isNotEqualTo(library);
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/people/" + natePersonId + "/exercises/" + library + "/favorite")
                        .header("Authorization", bearer(ownerToken)))
                .andExpect(status().isOk());
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        List<Long> favourites = new java.util.ArrayList<>();
        callTool(tokens.access, "search_exercises", Map.of("person", natePersonId, "favourites_only", true))
                .at("/result/structuredContent/exercises").forEach(e -> favourites.add(e.get("id").asLong()));
        assertThat(favourites).containsExactly(library);

        List<Long> searched = new java.util.ArrayList<>();
        callTool(tokens.access, "search_exercises", Map.of("text", "romanian deadlift"))
                .at("/result/structuredContent/exercises").forEach(e -> searched.add(e.get("id").asLong()));
        assertThat(searched).contains(own).doesNotContain(library);

        // Looking data up by name hides nothing: the library row's sets count beside the twin.
        logSet(natePersonId, library, 135, 5);
        JsonNode stats = callTool(tokens.access, "query_training_stats",
                Map.of("exercise_names", List.of("romanian"), "measures", List.of("sets")))
                .at("/result/structuredContent/rows");
        assertThat(stats).hasSize(1);
        assertThat(stats.get(0).get("sets").asInt()).isEqualTo(1);
    }

    @Test
    void bodyWeightListsCheckInsOldestFirstWithinTheRange() throws Exception {
        for (String day : List.of("2026-03-20", "2026-03-01", "2026-03-10")) {
            postJson(ownerToken, "/api/people/" + natePersonId + "/check-ins",
                    Map.of("enteredAt", day + "T18:00:00Z", "bodyWeight", 180, "bodyWeightUnit", "lb"))
                    .andExpect(status().is2xxSuccessful());
        }
        postJson(ownerToken, "/api/people/" + natePersonId + "/check-ins",
                Map.of("enteredAt", "2026-03-05T18:00:00Z", "note", "No scale today"))
                .andExpect(status().is2xxSuccessful());
        Tokens tokens = connect(ownerToken, List.of(natePersonId));

        JsonNode all = callTool(tokens.access, "get_body_weight", Map.of("person", natePersonId))
                .at("/result/structuredContent/entries");
        List<String> days = new java.util.ArrayList<>();
        all.forEach(e -> days.add(e.get("date").asText()));
        assertThat(days).containsExactly("2026-03-01", "2026-03-10", "2026-03-20");
        assertThat(all.get(0).get("unit").asText()).isEqualTo("lb");

        JsonNode ranged = callTool(tokens.access, "get_body_weight",
                Map.of("person", natePersonId, "from", "2026-03-10", "to", "2026-03-20"))
                .at("/result/structuredContent/entries");
        assertThat(ranged).hasSize(2);

        assertThat(callTool(tokens.access, "get_body_weight", Map.of("person", samPersonId))
                .at("/result/isError").asBoolean()).isTrue();
        assertThat(callTool(tokens.access, "get_body_weight", Map.of("person", natePersonId, "from", "March"))
                .at("/result/isError").asBoolean()).isTrue();
    }

    @Test
    void refreshWithoutTheAppsClientIdIsRefused() throws Exception {
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/oauth/token")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("grant_type", "refresh_token").param("refresh_token", tokens.refresh))
                .andExpect(status().isBadRequest());
    }

    @Test
    void aConnectionWhoseLoginWasRemovedEndsAndLeavesTheOwnersList() throws Exception {
        connect(samToken, List.of(samPersonId));
        mockMvc.perform(delete("/api/account/logins/" + samPersonId).header("Authorization", bearer(ownerToken)))
                .andExpect(status().isNoContent());
        JsonNode ownerView = json(mockMvc.perform(get("/api/ai-connect/connections")
                .header("Authorization", bearer(ownerToken))).andExpect(status().isOk()));
        assertThat(ownerView.get("household")).isEmpty();
        // Sam had no other household, so removing the login deleted it, and its AI connections with
        // it (LoginDeletionService, Duet loop 3): nothing is left for the sweep to end.
        assertThat(store.revokeConnectionsWithoutMembership(java.time.Instant.now())).isZero();
    }

    // ── Codes and refresh tokens ──────────────────────────────────────────────────────────────

    @Test
    void aCodePresentedTwiceEndsTheConnectionItMade() throws Exception {
        Pending pending = authorizeAndApprove(ownerToken, List.of(natePersonId));
        Tokens tokens = tokensOf(exchange(pending).andExpect(status().isOk()));
        exchange(pending).andExpect(status().isBadRequest());
        mockMvc.perform(mcp(tokens.access, "tools/list", Map.of())).andExpect(status().isUnauthorized());
    }

    @Test
    void aWrongPkceVerifierIsRefused() throws Exception {
        Pending pending = authorizeAndApprove(ownerToken, List.of(natePersonId));
        pending.pkce.verifier = new Pkce().verifier;
        JsonNode error = json(exchange(pending).andExpect(status().isBadRequest()));
        assertThat(error.get("error").asText()).isEqualTo("invalid_grant");
    }

    @Test
    void refreshRotatesAndTheNewTokensWork() throws Exception {
        Tokens first = connect(ownerToken, List.of(natePersonId));
        Tokens second = tokensOf(refresh(first.refresh, first.clientId).andExpect(status().isOk()));
        assertThat(second.refresh).isNotEqualTo(first.refresh);
        mockMvc.perform(mcp(second.access, "tools/list", Map.of())).andExpect(status().isOk());
        // Within the reuse leeway a second refresh with the old token is a parallel refresh, not theft.
        refresh(first.refresh, first.clientId).andExpect(status().isOk());
    }

    // Claude on lower, 2026-12-02: refreshed at 11:36, lost the new token, and sent the old one again
    // at 11:42. The replacement was never used, so this is a client that lost a token, not a thief,
    // and the connection must survive. Red-checked: without the grace this answers 400 and ends it.
    @Test
    void aClientThatLostItsNewRefreshTokenKeepsItsConnection() throws Exception {
        Tokens first = connect(ownerToken, List.of(natePersonId));
        Tokens lost = tokensOf(refresh(first.refresh, first.clientId).andExpect(status().isOk()));
        long connectionId = connectionOf(first.refresh);
        shiftRefreshHistory(connectionId, Duration.ofMinutes(6));

        Tokens kept = tokensOf(refresh(first.refresh, first.clientId).andExpect(status().isOk()));

        assertThat(store.findConnection(connectionId).orElseThrow().active()).isTrue();
        mockMvc.perform(mcp(kept.access, "tools/list", Map.of())).andExpect(status().isOk());
        refresh(kept.refresh, first.clientId).andExpect(status().isOk());
        assertThat(lost.refresh).isNotEqualTo(kept.refresh);
    }

    // The strict rule still holds once the replacement HAS been used: two parties hold the chain, and
    // the server cannot tell which is the real one (RFC 9700 4.14.2).
    @Test
    void aUsedRefreshTokenBackAfterItsReplacementWasUsedStillEndsTheConnection() throws Exception {
        Tokens first = connect(ownerToken, List.of(natePersonId));
        Tokens second = tokensOf(refresh(first.refresh, first.clientId).andExpect(status().isOk()));
        Tokens third = tokensOf(refresh(second.refresh, first.clientId).andExpect(status().isOk()));
        long connectionId = connectionOf(first.refresh);
        shiftRefreshHistory(connectionId, Duration.ofMinutes(6));

        refresh(first.refresh, first.clientId).andExpect(status().isBadRequest());

        assertThat(store.findConnection(connectionId).orElseThrow().active()).isFalse();
        refresh(third.refresh, first.clientId).andExpect(status().isBadRequest());
    }

    // And the grace is bounded: past it, even an unused replacement does not save the connection.
    @Test
    void aUsedRefreshTokenBackPastTheGraceEndsTheConnection() throws Exception {
        Tokens first = connect(ownerToken, List.of(natePersonId));
        refresh(first.refresh, first.clientId).andExpect(status().isOk());
        long connectionId = connectionOf(first.refresh);
        shiftRefreshHistory(connectionId, Duration.ofMinutes(61));

        refresh(first.refresh, first.clientId).andExpect(status().isBadRequest());

        assertThat(store.findConnection(connectionId).orElseThrow().active()).isFalse();
    }

    @Test
    void revokingTheRefreshTokenEndsTheConnection() throws Exception {
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        mockMvc.perform(post("/oauth/revoke").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("token", tokens.refresh)).andExpect(status().isOk());
        mockMvc.perform(mcp(tokens.access, "tools/list", Map.of())).andExpect(status().isUnauthorized());
        refresh(tokens.refresh, tokens.clientId).andExpect(status().isBadRequest());
    }

    // ── The two token kinds never cross ───────────────────────────────────────────────────────

    @Test
    void anAppSessionTokenNeverWorksOnMcpAndAnAiTokenNeverWorksOnTheApi() throws Exception {
        mockMvc.perform(mcp(ownerToken, "tools/list", Map.of())).andExpect(status().isUnauthorized());
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(tokens.access)))
                .andExpect(status().isUnauthorized());
    }

    // ── Who may share whom ────────────────────────────────────────────────────────────────────

    @Test
    void aMemberLoginCanShareOnlyThemselves() throws Exception {
        Pending pending = authorize();
        JsonNode details = json(postJson(samToken, "/api/ai-connect/requests/lookup", Map.of("request", pending.requestKey))
                .andExpect(status().isOk()));
        assertThat(details.get("people")).hasSize(1);
        assertThat(details.at("/people/0/id").asLong()).isEqualTo(samPersonId);
        postJson(samToken, "/api/ai-connect/requests/approve",
                Map.of("request", pending.requestKey, "people", List.of(leoPersonId), "timeZone", "UTC", "adult", true))
                .andExpect(status().isForbidden());
    }

    @Test
    void connectingNeedsTheEighteenOrOlderConfirmationAndTheRequestSurvivesWithoutIt() throws Exception {
        Pending pending = authorize();
        // Missing is what a page loaded before the question existed sends.
        for (Map<String, Object> answer : List.<Map<String, Object>>of(Map.of(), Map.of("adult", false))) {
            Map<String, Object> body = new HashMap<>(answer);
            body.putAll(Map.of("request", pending.requestKey, "people", List.of(natePersonId), "timeZone", "UTC"));
            postJson(ownerToken, "/api/ai-connect/requests/approve", body)
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("18 or older")));
        }
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
        verify(emailService, never()).sendAiAppConnected(any());

        postJson(ownerToken, "/api/ai-connect/requests/approve",
                Map.of("request", pending.requestKey, "people", List.of(natePersonId), "timeZone", "UTC", "adult", true))
                .andExpect(status().isOk());
    }

    @Test
    void aFreeHouseholdCannotConnect() throws Exception {
        setPlan("FREE");
        Pending pending = authorize();
        postJson(ownerToken, "/api/ai-connect/requests/approve",
                Map.of("request", pending.requestKey, "people", List.of(natePersonId), "timeZone", "UTC", "adult", true))
                .andExpect(status().isConflict());
    }

    @Test
    void aLapsedPlanPausesTheConnectionInsteadOfEndingIt() throws Exception {
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        setPlan("FREE");
        JsonNode paused = callTool(tokens.access, "get_household", Map.of());
        assertThat(paused.at("/result/isError").asBoolean()).isTrue();
        assertThat(paused.at("/result/content/0/text").asText()).isEqualTo(AiToolGuard.NO_PLAN);
        setPlan("PLUS");
        assertThat(callTool(tokens.access, "get_household", Map.of()).at("/result/isError").asBoolean()).isFalse();
    }

    // ── The "an AI app was connected" email ──────────────────────────────────────────────────

    @Test
    void anApprovedConnectionEmailsTheLoginThatApprovedItOnce() throws Exception {
        connect(ownerToken, List.of(natePersonId, leoPersonId));

        verify(emailService, timeout(2000)).sendAiAppConnected(argThat(e -> ownerEmail.equals(e.email())
                && "Claude".equals(e.appName()) && "claude".equals(e.appKind())
                && List.of("Nate", "Leo").equals(e.people())));
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
        verify(emailService).sendAiAppConnected(any());
    }

    @Test
    void aMembersConnectionEmailsTheMemberNotTheOwner() throws Exception {
        connect(samToken, List.of(samPersonId));

        verify(emailService, timeout(2000)).sendAiAppConnected(argThat(e -> e.email().startsWith("ai-sam-")
                && List.of("Sam").equals(e.people())));
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
        verify(emailService).sendAiAppConnected(any());
    }

    @Test
    void aDeniedRefusedOrExpiredRequestEmailsNobody() throws Exception {
        // Cancel on the consent page.
        Pending denied = authorize();
        postJson(ownerToken, "/api/ai-connect/requests/deny", Map.of("request", denied.requestKey))
                .andExpect(status().isOk());
        // A person this login can't share.
        Pending refused = authorize();
        postJson(samToken, "/api/ai-connect/requests/approve",
                Map.of("request", refused.requestKey, "people", List.of(leoPersonId), "timeZone", "UTC", "adult", true))
                .andExpect(status().isForbidden());
        // A request already decided (the deny above) can't be approved after all.
        postJson(ownerToken, "/api/ai-connect/requests/approve",
                Map.of("request", denied.requestKey, "people", List.of(natePersonId), "timeZone", "UTC", "adult", true))
                .andExpect(status().isNotFound());
        // Free.
        setPlan("FREE");
        Pending free = authorize();
        postJson(ownerToken, "/api/ai-connect/requests/approve",
                Map.of("request", free.requestKey, "people", List.of(natePersonId), "timeZone", "UTC", "adult", true))
                .andExpect(status().isConflict());

        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
        verify(emailService, never()).sendAiAppConnected(any());
    }

    @Test
    void aPasswordResetEndsTheConnectionsThatLoginMade() throws Exception {
        // The email's "if this wasn't you" remedy. It must be the complete one: a reset ends every AI
        // connection the login made, not only its app sessions.
        Tokens tokens = connect(ownerToken, List.of(natePersonId));
        mockMvc.perform(mcp(tokens.access, "tools/list", Map.of())).andExpect(status().isOk());

        postJson(ownerToken, "/api/auth/forgot-password", Map.of("email", ownerEmail)).andExpect(status().isOk());
        postJson(ownerToken, "/api/auth/reset-password",
                Map.of("email", ownerEmail, "code", testCodeCache.get(ownerEmail), "password", "a-brand-new-password"))
                .andExpect(status().isOk());

        mockMvc.perform(mcp(tokens.access, "tools/list", Map.of())).andExpect(status().isUnauthorized());
        refresh(tokens.refresh, tokens.clientId).andExpect(status().isBadRequest());
    }

    // ── Settings: list and Disconnect ─────────────────────────────────────────────────────────

    @Test
    void disconnectEndsAccessOnTheNextCallAndTheOwnerSeesEveryConnection() throws Exception {
        Tokens sams = connect(samToken, List.of(samPersonId));
        JsonNode ownerView = json(mockMvc.perform(get("/api/ai-connect/connections")
                .header("Authorization", bearer(ownerToken))).andExpect(status().isOk()));
        assertThat(ownerView.get("household")).hasSize(1);
        long id = ownerView.at("/household/0/id").asLong();

        // Sam cannot see or end anyone else's; a member's view of the owner's list is empty.
        JsonNode samView = json(mockMvc.perform(get("/api/ai-connect/connections")
                .header("Authorization", bearer(samToken))).andExpect(status().isOk()));
        assertThat(samView.get("yours")).hasSize(1);
        assertThat(samView.get("household")).isEmpty();

        mockMvc.perform(delete("/api/ai-connect/connections/" + id).header("Authorization", bearer(ownerToken)))
                .andExpect(status().isNoContent());
        mockMvc.perform(mcp(sams.access, "tools/list", Map.of())).andExpect(status().isUnauthorized());
    }

    @Test
    void aPersonIncludedInSomebodyElsesConnectionIsToldSo() throws Exception {
        // The owner shares Sam (Sam has a login; the owner can log for him, so may share him).
        connect(ownerToken, List.of(natePersonId, samPersonId));
        JsonNode samView = json(mockMvc.perform(get("/api/ai-connect/connections")
                .header("Authorization", bearer(samToken))).andExpect(status().isOk()));
        assertThat(samView.get("includingYou")).hasSize(1);
        assertThat(samView.at("/includingYou/0/connectedBy").asText()).isEqualTo("Nate");
    }

    // ── Helpers ───────────────────────────────────────────────────────────────────────────────

    private static final class Pkce {
        String verifier;
        final String challenge;

        Pkce() throws Exception {
            byte[] bytes = new byte[32];
            new java.security.SecureRandom().nextBytes(bytes);
            verifier = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        }
    }

    private static final class Pending {
        String clientId;
        String requestKey;
        Pkce pkce;
        String code;
    }

    private record Tokens(String access, String refresh, String clientId) {
    }

    private MvcResult lastExchange;

    private Tokens connect(String sessionToken, List<Long> people) throws Exception {
        Pending pending = authorizeAndApprove(sessionToken, people);
        Tokens tokens = tokensOf(exchange(pending).andExpect(status().isOk()));
        return new Tokens(tokens.access, tokens.refresh, pending.clientId);
    }

    private Pending authorize() throws Exception {
        Pending pending = new Pending();
        pending.clientId = json(register(List.of(CLAUDE_CALLBACK))).get("client_id").asText();
        pending.pkce = new Pkce();
        MvcResult result = mockMvc.perform(get("/oauth/authorize")
                        .param("response_type", "code").param("client_id", pending.clientId)
                        .param("redirect_uri", CLAUDE_CALLBACK).param("state", "xyz")
                        .param("code_challenge", pending.pkce.challenge).param("code_challenge_method", "S256")
                        .param("scope", "huddle.read"))
                .andExpect(status().isFound()).andReturn();
        pending.requestKey = query(result.getResponse().getHeader("Location")).get("request");
        return pending;
    }

    private Pending authorizeAndApprove(String sessionToken, List<Long> people) throws Exception {
        Pending pending = authorize();
        JsonNode approved = json(postJson(sessionToken, "/api/ai-connect/requests/approve",
                Map.of("request", pending.requestKey, "people", people, "timeZone", "America/Chicago", "adult", true))
                .andExpect(status().isOk()));
        Map<String, String> back = query(approved.get("redirectUrl").asText());
        assertThat(back.get("state")).isEqualTo("xyz");
        assertThat(back.get("iss")).isNotBlank();
        pending.code = back.get("code");
        return pending;
    }

    private ResultActions exchange(Pending pending) throws Exception {
        ResultActions actions = mockMvc.perform(post("/oauth/token")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("grant_type", "authorization_code").param("code", pending.code)
                .param("redirect_uri", CLAUDE_CALLBACK).param("client_id", pending.clientId)
                .param("code_verifier", pending.pkce.verifier));
        lastExchange = actions.andReturn();
        return actions;
    }

    private long connectionOf(String refreshToken) {
        return store.findRefreshToken(AiSecrets.sha256(refreshToken)).orElseThrow().connectionId();
    }

    // Moves this connection's whole refresh history into the past, so a re-sent token arrives that
    // long after its rotation without the test waiting (this class runs on the real clock).
    private void shiftRefreshHistory(long connectionId, Duration ago) {
        jdbcTemplate.update("UPDATE ai_refresh_tokens SET created_at = DATEADD(second, ?, created_at), "
                        + "used_at = DATEADD(second, ?, used_at) WHERE connection_id = ?",
                -ago.toSeconds(), -ago.toSeconds(), connectionId);
    }

    private ResultActions refresh(String refreshToken, String clientId) throws Exception {
        return mockMvc.perform(post("/oauth/token")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("grant_type", "refresh_token").param("refresh_token", refreshToken)
                .param("client_id", clientId));
    }

    private Tokens tokensOf(ResultActions actions) throws Exception {
        return tokensOf(actions.andReturn());
    }

    private Tokens tokensOf(MvcResult result) throws Exception {
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        return new Tokens(body.get("access_token").asText(), body.get("refresh_token").asText(), null);
    }

    private ResultActions register(List<String> redirectUris) throws Exception {
        return mockMvc.perform(post("/oauth/register").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("redirect_uris", redirectUris, "client_name", "Claude"))));
    }

    private org.springframework.test.web.servlet.RequestBuilder mcp(String token, String method, Map<String, Object> params)
            throws Exception {
        var builder = post("/mcp")
                .contentType(MediaType.APPLICATION_JSON)
                .accept(MediaType.APPLICATION_JSON, MediaType.TEXT_EVENT_STREAM)
                .content(objectMapper.writeValueAsString(Map.of("jsonrpc", "2.0", "id", 1, "method", method,
                        "params", params)));
        if (token != null) builder.header("Authorization", bearer(token));
        return builder;
    }

    private JsonNode callTool(String token, String name, Map<String, Object> arguments) throws Exception {
        return json(mockMvc.perform(mcp(token, "tools/call", Map.of("name", name, "arguments", arguments)))
                .andExpect(status().isOk()));
    }

    private ResultActions postJson(String token, String path, Object body) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path)
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private static Map<String, String> query(String url) {
        Map<String, String> values = new HashMap<>();
        String raw = URI.create(url).getRawQuery();
        if (raw == null) return values;
        for (String pair : raw.split("&")) {
            String[] kv = pair.split("=", 2);
            values.put(kv[0], kv.length > 1 ? URLDecoder.decode(kv[1], StandardCharsets.UTF_8) : "");
        }
        return values;
    }

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private void setPlan(String plan) throws Exception {
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/auth/test/billing-plan")
                        .header("X-E2E-Test-Key", TEST_KEY).param("email", ownerEmail).param("plan", plan))
                .andExpect(status().isNoContent());
    }

    private long addPerson(String name) throws Exception {
        return json(postJson(ownerToken, "/api/people", Map.of("name", name)).andExpect(status().isOk())).get("id").asLong();
    }

    private long createExercise(String name) throws Exception {
        return json(postJson(ownerToken, "/api/exercises", Map.of("name", name)).andExpect(status().isOk())).get("id").asLong();
    }

    private void logSet(long personId, long exerciseId, int weight, int reps) throws Exception {
        postJson(ownerToken, "/api/people/" + personId + "/live-sets",
                Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps))
                .andExpect(status().is2xxSuccessful());
    }

    private String memberLogin(String personName, String email) throws Exception {
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/auth/test/member")
                        .header("X-E2E-Test-Key", TEST_KEY).param("ownerEmail", ownerEmail)
                        .param("personName", personName).param("memberEmail", email).param("password", "password123"))
                .andExpect(status().isNoContent());
        return json(mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "password123")))))
                .get("token").asText();
    }
}
