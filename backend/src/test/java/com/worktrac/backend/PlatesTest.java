package com.worktrac.backend;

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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What the plate drawing remembers: the household's plates (V198) and each person's bar on an exercise (V199).
 * Which plates go on is worked out on the phone (utils/plates.js).
 */
@AutoConfigureMockMvc
class PlatesTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, PlatesTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String ownerEmail;
    private String owner;
    private long nate;
    private long sam;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        ownerEmail = "plates-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registered = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate");
        owner = registered.get("token").asText();
        nate = registered.get("person").get("id").asLong();
        sam = json(mockMvc.perform(post("/api/people").header("Authorization", "Bearer " + owner)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sam\"}"))).get("id").asLong();
        exerciseId = json(read(owner, "/api/exercises")).get(0).get("id").asLong();
    }

    @Test
    @DisplayName("a household says how many pairs it has, for pounds and kilos apart, and can go back to a full gym set")
    void householdPlates() throws Exception {
        assertThat(accountPlates(owner)).isEmpty();

        plates(owner, "lb", Map.of("45", 2, "2.5", 1)).andExpect(status().isOk());
        assertThat(accountPlates(owner).toString())
                .isEqualTo("{\"lb\":{\"55\":0,\"45\":2,\"35\":0,\"25\":0,\"10\":0,\"5\":0,\"2.5\":1}}");
        plates(owner, "kg", Map.of("20", 1)).andExpect(status().isOk());
        plates(owner, "lb", null).andExpect(status().isOk());
        assertThat(accountPlates(owner).toString())
                .isEqualTo("{\"kg\":{\"25\":0,\"20\":1,\"15\":0,\"10\":0,\"5\":0,\"2.5\":0,\"1.25\":0}}");
        plates(owner, "kg", null).andExpect(status().isOk());
        assertThat(accountPlates(owner)).isEmpty();
    }

    @Test
    @DisplayName("change plates are listed only where there are some, and alone they leave the full gym set as it is")
    void changePlates() throws Exception {
        plates(owner, "lb", Map.of("0.5", 1, "1.25", 2, "1", 0)).andExpect(status().isOk());
        assertThat(accountPlates(owner).toString()).isEqualTo("{\"lb\":{\"1.25\":2,\"0.5\":1}}");
        plates(owner, "lb", Map.of("45", 1, "0.25", 1)).andExpect(status().isOk());
        assertThat(accountPlates(owner).toString()).isEqualTo(
                "{\"lb\":{\"55\":0,\"45\":1,\"35\":0,\"25\":0,\"10\":0,\"5\":0,\"2.5\":0,\"0.25\":1}}");
        plates(owner, "lb", Map.of("0.5", 0)).andExpect(status().isOk());
        assertThat(accountPlates(owner)).isEmpty();
        plates(owner, "kg", Map.of("0.6", 1)).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("the longest list there can be fits, and nonsense is refused")
    void householdPlatesLimits() throws Exception {
        plates(owner, "lb", twentyOfEach("55", "45", "35", "25", "10", "5", "2.5", "1.25", "1", "0.75", "0.5", "0.25"))
                .andExpect(status().isOk());
        plates(owner, "kg", twentyOfEach("25", "20", "15", "10", "5", "2.5", "1.25", "1", "0.75", "0.5", "0.25"))
                .andExpect(status().isOk());
        assertThat(accountPlates(owner).get("kg")).hasSize(11);
        String kept = accountPlates(owner).toString();
        plates(owner, "lb", Map.of("44", 1)).andExpect(status().isBadRequest());
        plates(owner, "lb", Map.of("45", 21)).andExpect(status().isBadRequest());
        plates(owner, "lb", Map.of("45", -1)).andExpect(status().isBadRequest());
        plates(owner, "stone", Map.of("45", 1)).andExpect(status().isBadRequest());
        assertThat(accountPlates(owner).toString()).isEqualTo(kept);
    }

    @Test
    @DisplayName("a family member reads the household's plates and can't change them")
    void householdPlatesAreTheOwners() throws Exception {
        String memberEmail = "plates-member-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", ownerEmail).param("plan", "PLUS")).andExpect(status().isNoContent());
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                .param("ownerEmail", ownerEmail).param("personName", "Sam")
                .param("memberEmail", memberEmail).param("password", "password123")).andExpect(status().isNoContent());
        String member = json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", memberEmail, "password", "password123")))))
                .get("token").asText();

        plates(owner, "lb", Map.of("45", 2)).andExpect(status().isOk());
        plates(member, "lb", Map.of("45", 9)).andExpect(status().isForbidden());
        assertThat(accountPlates(member).get("lb").get("45").asInt()).isEqualTo(2);
        // Their own bar is theirs to set, and nobody else's is.
        bar(member, sam, true, 15.0, "lb").andExpect(status().isOk());
        bar(member, nate, true, 15.0, "lb").andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("each person has their own bar on an exercise, which then stays on their list")
    void barPerPerson() throws Exception {
        assertThat(row(sam)).isNull();
        bar(owner, sam, null, 15.0, "lb").andExpect(status().isOk());
        JsonNode sams = row(sam);
        assertThat(sams.get("barWeight").asDouble()).isEqualTo(15.0);
        assertThat(sams.get("barUnit").asText()).isEqualTo("lb");
        assertThat(sams.get("showPlates").isNull()).isTrue();
        assertThat(row(nate)).isNull();

        bar(owner, sam, false, null, null).andExpect(status().isOk());
        assertThat(row(sam).get("showPlates").asBoolean()).isFalse();
        assertThat(row(sam).get("barWeight").isNull()).isTrue();
        bar(owner, sam, null, null, null).andExpect(status().isOk());
        assertThat(row(sam)).isNull();
    }

    @Test
    @DisplayName("a bar weight needs a unit and a sensible number")
    void barLimits() throws Exception {
        bar(owner, nate, true, 45.0, null).andExpect(status().isBadRequest());
        bar(owner, nate, true, -1.0, "lb").andExpect(status().isBadRequest());
        bar(owner, nate, true, 10000.0, "lb").andExpect(status().isBadRequest());
        bar(owner, nate, true, 45.0, "st").andExpect(status().isBadRequest());
        assertThat(row(nate)).isNull();
    }

    private static Map<String, Integer> twentyOfEach(String... sizes) {
        return Arrays.stream(sizes).collect(Collectors.toMap(size -> size, size -> 20));
    }

    private ResultActions plates(String token, String unit, Map<String, Integer> pairs) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("unit", unit);
        body.put("pairs", pairs);
        return write(token, "/api/account/plates", body);
    }

    private ResultActions bar(String token, long personId, Boolean show, Double weight, String unit) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("showPlates", show);
        body.put("barWeight", weight);
        body.put("barUnit", unit);
        return write(token, "/api/people/" + personId + "/exercises/" + exerciseId + "/plates", body);
    }

    private JsonNode accountPlates(String token) throws Exception {
        return json(read(token, "/api/auth/me")).get("account").get("plates");
    }

    private JsonNode row(long personId) throws Exception {
        for (JsonNode row : json(read(owner, "/api/people/" + personId + "/exercises"))) {
            if (row.get("id").asLong() == exerciseId) {
                return row;
            }
        }
        return null;
    }

    private ResultActions write(String token, String path, Object body) throws Exception {
        return mockMvc.perform(put(path).header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions read(String token, String path) throws Exception {
        return mockMvc.perform(get(path).header("Authorization", "Bearer " + token)).andExpect(status().isOk());
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }
}
