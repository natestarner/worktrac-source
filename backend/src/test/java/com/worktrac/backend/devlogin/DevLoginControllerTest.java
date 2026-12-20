package com.worktrac.backend.devlogin;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.EmailTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What the local dev sign-in does once it exists (every @SpringBootTest runs the local profile; that
 * it exists ONLY there is DevLoginProfileGateTest's job): it lists and signs in the seeded addresses,
 * and nothing else, with no session and no password, and the session it mints is a real one.
 */
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "app.dev-login.email-pattern=^dev-seed-[a-z0-9-]+@example\\.com$",
        "app.admin.emails=dev-seed-admin@example.com"})
class DevLoginControllerTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, DevLoginControllerTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @MockitoBean private EmailService emailService;
    @Autowired @Qualifier("emailTaskExecutor") private Executor emailTaskExecutor;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @AfterEach
    void letInFlightEmailsFinish() {
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
    }

    private String unique(String prefix) {
        return prefix + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private void register(String email) throws Exception {
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Taylor");
    }

    private JsonNode accounts() throws Exception {
        String body = mockMvc.perform(get("/api/dev/login/accounts"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    private List<String> emails(JsonNode accounts) {
        List<String> emails = new ArrayList<>();
        accounts.forEach(a -> emails.add(a.get("email").asText()));
        return emails;
    }

    @Test
    void listsOnlyTheSeededAddresses() throws Exception {
        String seeded = unique("dev-seed-");
        String other = unique("someone-");
        register(seeded);
        register(other);

        JsonNode accounts = accounts();
        assertThat(emails(accounts)).contains(seeded).doesNotContain(other);

        JsonNode mine = null;
        for (JsonNode a : accounts) {
            if (a.get("email").asText().equals(seeded)) mine = a;
        }
        assertThat(mine.get("admin").asBoolean()).isFalse();
        JsonNode household = mine.get("households").get(0);
        assertThat(household.get("plan").asText()).isEqualTo("FREE");
        assertThat(household.get("role").asText()).isEqualTo("OWNER");
        assertThat(household.get("personName").asText()).isEqualTo("Taylor");
    }

    @Test
    void signsInASeededAddressWithARealSession() throws Exception {
        String seeded = unique("dev-seed-");
        register(seeded);

        String body = mockMvc.perform(post("/api/dev/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + seeded.toUpperCase() + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = objectMapper.readTree(body).get("token").asText();

        // The real session: /me accepts it as this login.
        String me = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(objectMapper.readTree(me).get("user").get("email").asText()).isEqualTo(seeded);
    }

    @Test
    void refusesAnyAddressOutsideThePattern() throws Exception {
        String other = unique("someone-");
        register(other);

        mockMvc.perform(post("/api/dev/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + other + "\"}"))
                .andExpect(status().isNotFound());
        // Inside the pattern but never registered: the same 404.
        mockMvc.perform(post("/api/dev/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + unique("dev-seed-") + "\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void marksTheAdminAndSignsThemInAsAdmin() throws Exception {
        String admin = "dev-seed-admin@example.com";
        register(admin);

        JsonNode entry = null;
        for (JsonNode a : accounts()) {
            if (a.get("email").asText().equals(admin)) entry = a;
        }
        assertThat(entry.get("admin").asBoolean()).isTrue();

        String body = mockMvc.perform(post("/api/dev/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + admin + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(objectMapper.readTree(body).get("user").get("role").asText()).isEqualTo("ADMIN");
    }
}
