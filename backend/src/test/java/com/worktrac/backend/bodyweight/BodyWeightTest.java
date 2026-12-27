package com.worktrac.backend.bodyweight;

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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Body weight, and above all who can read it: that person and whoever logs for them, nobody else at home. */
@AutoConfigureMockMvc
class BodyWeightTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, BodyWeightTest.class);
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

    private String ownerEmail;
    private String owner;
    private long nate;
    private long sam;

    @BeforeEach
    void setUp() throws Exception {
        ownerEmail = "weight-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate");
        owner = registered.get("token").asText();
        nate = registered.get("person").get("id").asLong();
        sam = json(send(owner, post("/api/people"), Map.of("name", "Sam"))).get("id").asLong();
    }

    @Test
    @DisplayName("it is off until somebody says the person is an adult, and that is written down")
    void adultsOnly() throws Exception {
        assertThat(isOn(owner, nate)).isFalse();
        send(owner, put(tracking(nate)), Map.of("enabled", true)).andExpect(status().isBadRequest());
        send(owner, put(tracking(nate)), Map.of("enabled", true, "adult", false)).andExpect(status().isBadRequest());
        // Saved nowhere, and not refused: it may have waited on a phone.
        weigh(owner, nate, "2026-12-27", 182.4, "lb").andExpect(status().isNoContent());
        assertThat(weights(owner, nate)).isEmpty();

        turnOn(owner, nate);
        assertThat(isOn(owner, nate)).isTrue();
        assertThat(isOn(owner, sam)).isFalse();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM body_weight_consents WHERE person_id = ? "
                + "AND confirmed_by_user_id = (SELECT id FROM users WHERE email = ?) AND confirmed_at IS NOT NULL",
                Integer.class, nate, ownerEmail)).isEqualTo(1);
    }

    @Test
    @DisplayName("one weight a day, newest first; saving or removing a day twice changes nothing")
    void oneADay() throws Exception {
        turnOn(owner, nate);
        weigh(owner, nate, "2026-12-20", 183.0, "lb").andExpect(status().isNoContent());
        weigh(owner, nate, "2026-12-27", 82.7, "kg").andExpect(status().isNoContent());
        weigh(owner, nate, "2026-12-20", 182.6, "lb").andExpect(status().isNoContent());
        weigh(owner, nate, "2026-12-20", 182.6, "lb").andExpect(status().isNoContent());
        assertThat(weights(owner, nate).toString()).isEqualTo(
                "[{\"date\":\"2026-12-27\",\"weight\":82.7,\"unit\":\"kg\"},{\"date\":\"2026-12-20\",\"weight\":182.6,\"unit\":\"lb\"}]");

        send(owner, delete(weightOn(nate, "2026-12-27")), null).andExpect(status().isNoContent());
        send(owner, delete(weightOn(nate, "2026-12-27")), null).andExpect(status().isNoContent());
        assertThat(weights(owner, nate)).hasSize(1);
    }

    @Test
    @DisplayName("what can't be a weight is refused")
    void limits() throws Exception {
        turnOn(owner, nate);
        weigh(owner, nate, "2026-12-27", 0, "lb").andExpect(status().isBadRequest());
        weigh(owner, nate, "2026-12-27", 10000, "lb").andExpect(status().isBadRequest());
        weigh(owner, nate, "2026-12-27", 180, "st").andExpect(status().isBadRequest());
        assertThat(weights(owner, nate)).isEmpty();
    }

    @Test
    @DisplayName("turning it off deletes every weight")
    void turningOffDeletes() throws Exception {
        turnOn(owner, nate);
        weigh(owner, nate, "2026-12-27", 182.4, "lb");
        send(owner, put(tracking(nate)), Map.of("enabled", false)).andExpect(status().isNoContent());
        send(owner, put(tracking(nate)), Map.of("enabled", false)).andExpect(status().isNoContent());
        assertThat(isOn(owner, nate)).isFalse();
        turnOn(owner, nate);
        assertThat(weights(owner, nate)).isEmpty();
    }

    @Test
    @DisplayName("a family member sees everyone's workouts, their own weight, and nobody else's")
    void familyMembers() throws Exception {
        plan("PLUS");
        String member = memberLogin("Sam", "MEMBER");
        turnOn(owner, nate);
        weigh(owner, nate, "2026-12-27", 182.4, "lb");
        send(member, get("/api/people/" + nate + "/exercises"), null).andExpect(status().isOk());

        assertThat(isOn(member, nate)).isFalse();
        send(member, get(weightsOf(nate)), null).andExpect(status().isForbidden());
        send(member, get("/api/people/" + nate + "/body-weights.csv"), null).andExpect(status().isForbidden());
        weigh(member, nate, "2026-12-27", 100, "lb").andExpect(status().isForbidden());
        send(member, delete(weightOn(nate, "2026-12-27")), null).andExpect(status().isForbidden());
        send(member, put(tracking(nate)), Map.of("enabled", false)).andExpect(status().isForbidden());
        assertThat(weights(owner, nate)).hasSize(1);

        // Whether somebody is an adult is not for their own sign-in to say.
        send(member, put(tracking(sam)), Map.of("enabled", true, "adult", true)).andExpect(status().isForbidden());
        turnOn(owner, sam);
        weigh(member, sam, "2026-12-27", 150, "lb").andExpect(status().isNoContent());
        assertThat(isOn(member, sam)).isTrue();
        assertThat(weights(member, sam)).hasSize(1);
        assertThat(weights(owner, sam)).hasSize(1);
    }

    @Test
    @DisplayName("a trainer turns it on for a client, who can then use it and turn it off")
    void trainersClients() throws Exception {
        plan("PRO");
        String client = memberLogin("Sam", "MEMBER");
        send(client, put(tracking(sam)), Map.of("enabled", true, "adult", true)).andExpect(status().isForbidden());
        turnOn(owner, sam);
        weigh(client, sam, "2026-12-27", 150, "lb").andExpect(status().isNoContent());
        assertThat(weights(owner, sam)).hasSize(1);
        send(client, put(tracking(sam)), Map.of("enabled", false)).andExpect(status().isNoContent());
        assertThat(isOn(owner, sam)).isFalse();
    }

    @Test
    @DisplayName("the export has it, oldest first, in a file of its own")
    void export() throws Exception {
        turnOn(owner, nate);
        weigh(owner, nate, "2026-12-27", 182.4, "lb");
        weigh(owner, nate, "2026-12-20", 83, "kg");
        String csv = "\uFEFFDate,Weight,Unit\n2026-12-20,83.00,kg\n2026-12-27,182.40,lb";
        byte[] own = send(owner, get("/api/people/" + nate + "/body-weights.csv"), null).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(own, StandardCharsets.UTF_8)).isEqualTo(csv);

        byte[] zip = send(owner, get("/api/export/all.zip"), null).andReturn().getResponse().getContentAsByteArray();
        Map<String, String> files = new TreeMap<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) {
                files.put(entry.getName().replaceAll("-\\d{4}-\\d{2}-\\d{2}", ""), new String(in.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        assertThat(files.keySet()).containsExactly("Nate-body-weight.csv", "Nate-workout-data.csv", "Sam-workout-data.csv");
        assertThat(files.get("Nate-body-weight.csv")).isEqualTo(csv);
    }

    @Test
    @DisplayName("removing a person takes their weights with them")
    void removingAPerson() throws Exception {
        turnOn(owner, sam);
        weigh(owner, sam, "2026-12-27", 150, "lb");
        send(owner, delete("/api/people/" + sam), null).andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM body_weights WHERE person_id = ?", Integer.class, sam)).isZero();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM body_weight_consents WHERE person_id = ?", Integer.class, sam)).isZero();
    }

    private void turnOn(String token, long personId) throws Exception {
        send(token, put(tracking(personId)), Map.of("enabled", true, "adult", true)).andExpect(status().isNoContent());
    }

    private ResultActions weigh(String token, long personId, String date, double weight, String unit) throws Exception {
        return send(token, put(weightOn(personId, date)), Map.of("weight", weight, "unit", unit));
    }

    private JsonNode weights(String token, long personId) throws Exception {
        return json(send(token, get(weightsOf(personId)), null).andExpect(status().isOk()));
    }

    private boolean isOn(String token, long personId) throws Exception {
        for (JsonNode person : json(send(token, get("/api/auth/me"), null)).get("people")) {
            if (person.get("id").asLong() == personId) {
                return person.get("bodyWeightOn").asBoolean();
            }
        }
        throw new AssertionError("not in the household: " + personId);
    }

    private static String tracking(long personId) {
        return "/api/people/" + personId + "/body-weight-tracking";
    }

    private static String weightsOf(long personId) {
        return "/api/people/" + personId + "/body-weights";
    }

    private static String weightOn(long personId, String date) {
        return weightsOf(personId) + "/" + date;
    }

    private void plan(String plan) throws Exception {
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", ownerEmail).param("plan", plan)).andExpect(status().isNoContent());
    }

    private String memberLogin(String personName, String role) throws Exception {
        String email = "weight-member-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                .param("ownerEmail", ownerEmail).param("personName", personName).param("role", role)
                .param("memberEmail", email).param("password", "password123")).andExpect(status().isNoContent());
        return json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "password123")))))
                .get("token").asText();
    }

    private ResultActions send(String token, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + token);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }
}
