package com.worktrac.backend.person;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Each person's own color (Duet loop 6, V158): what a new person starts on, who may change it, and
// that the migration kept everyone the color they showed before.
@AutoConfigureMockMvc
class PersonColorEndpointTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, PersonColorEndpointTest.class);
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

    private String suffix;
    private String ownerToken;
    private long nate;

    @BeforeEach
    void setUpHousehold() throws Exception {
        suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerToken = register("owner-" + suffix + "@example.com");
        nate = people(ownerToken).get(0).get("id").asLong();
    }

    private String register(String email) throws Exception {
        return RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate")
                .get("token").asText();
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private JsonNode people(String token) throws Exception {
        return json(mockMvc.perform(get("/api/people").header("Authorization", "Bearer " + token)).andExpect(status().isOk()));
    }

    private String colorOf(long personId) throws Exception {
        for (JsonNode person : people(ownerToken)) {
            if (person.get("id").asLong() == personId) {
                return person.get("color").asText();
            }
        }
        throw new AssertionError("No person " + personId);
    }

    private JsonNode add(String name, String color) throws Exception {
        Map<String, String> body = new HashMap<>(Map.of("name", name));
        if (color != null) {
            body.put("color", color);
        }
        return json(mockMvc.perform(post("/api/people").header("Authorization", "Bearer " + ownerToken)
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk()));
    }

    private ResultActions setColor(String token, long personId, String body) throws Exception {
        return mockMvc.perform(put("/api/people/" + personId + "/color").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static String color(String key) {
        return "{\"color\":\"" + key + "\"}";
    }

    private String memberLogin(String personName) throws Exception {
        String owner = "owner-" + suffix + "@example.com";
        String email = personName.toLowerCase() + "-" + suffix + "@example.com";
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                .param("email", owner).param("plan", "PLUS")).andExpect(status().isNoContent());
        mockMvc.perform(post("/api/auth/test/member").header("X-E2E-Test-Key", TEST_KEY)
                .param("ownerEmail", owner).param("personName", personName)
                .param("memberEmail", email).param("password", "password123")).andExpect(status().isNoContent());
        return json(mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "password123")))))
                .get("token").asText();
    }

    @Test
    void everyoneStartsOnAColorNobodyElseHasUnlessOneIsChosen() throws Exception {
        assertThat(colorOf(nate)).isEqualTo("terracotta");
        assertThat(add("Sam", null).get("color").asText()).isEqualTo("blue");
        assertThat(add("Leo", "plum").get("color").asText()).isEqualTo("plum");
        assertThat(add("Ava", null).get("color").asText()).isEqualTo("violet");
    }

    @Test
    void aColorCanBeChangedAndAnOlderAppsRenameLeavesItAlone() throws Exception {
        setColor(ownerToken, nate, color("olive")).andExpect(status().isOk());
        assertThat(colorOf(nate)).isEqualTo("olive");
        // An app from before colors sends a name alone.
        mockMvc.perform(patch("/api/people/" + nate).header("Authorization", "Bearer " + ownerToken)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Nathan\"}")).andExpect(status().isOk());
        assertThat(colorOf(nate)).isEqualTo("olive");
    }

    @Test
    void anythingThatIsNotAColorIsRefused() throws Exception {
        for (String body : new String[] {color("chartreuse"), color("#84477c"), color(""), "{}"}) {
            setColor(ownerToken, nate, body).andExpect(status().isBadRequest());
        }
        assertThat(colorOf(nate)).isEqualTo("terracotta");
    }

    @Test
    void aMemberChangesTheirOwnColorAndNobodyElses() throws Exception {
        long sam = add("Sam", null).get("id").asLong();
        String samToken = memberLogin("Sam");
        setColor(samToken, sam, color("sage")).andExpect(status().isOk());
        assertThat(colorOf(sam)).isEqualTo("sage");

        int refused = setColor(samToken, nate, color("sage")).andReturn().getResponse().getStatus();
        assertThat(refused).isIn(403, 404);
        assertThat(colorOf(nate)).isEqualTo("terracotta");
    }

    @Test
    void anotherHouseholdsPersonIsNotFound() throws Exception {
        String stranger = register("stranger-" + suffix + "@example.com");
        setColor(stranger, nate, color("sage")).andExpect(status().isNotFound());
        assertThat(colorOf(nate)).isEqualTo("terracotta");
    }

    // The migration's own backfill, run again over a household with no colors saved: by place, oldest
    // first, and a color somebody has is left alone.
    @Test
    void theMigrationKeepsEveryoneTheColorOfTheirPlace() throws Exception {
        long sam = add("Sam", null).get("id").asLong();
        long leo = add("Leo", "plum").get("id").asLong();
        jdbc.update("UPDATE people SET color = NULL WHERE id IN (?, ?)", nate, sam);

        String migration = new ClassPathResource("db/migration/V158__add_color_to_people.sql")
                .getContentAsString(StandardCharsets.UTF_8);
        jdbc.execute(migration.split("(?m)^GO\\s*$")[1]);

        assertThat(colorOf(nate)).isEqualTo("terracotta");
        assertThat(colorOf(sam)).isEqualTo("blue");
        assertThat(colorOf(leo)).isEqualTo("plum");
    }
}
