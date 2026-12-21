package com.worktrac.backend.account;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.admin.UsageDataRetention;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.EmailTestSupport;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Duet loop 3, P3 and P4: a login the last household removes is deleted (unless an invitation is
 * waiting for it, or it is an admin), the person and their workouts stay, the nightly sweep picks
 * up what revoke kept, and sign-up records lose the address and are kept 90 days.
 * {@code member-access.md}, "A login left with nowhere to go IS deleted".
 */
@AutoConfigureMockMvc
@TestPropertySource(properties = "app.admin.emails=" + LoginRemovalTest.ADMIN_EMAIL)
class LoginRemovalTest extends AbstractIntegrationTest {

    static final String ADMIN_EMAIL = "removal-admin@example.com";
    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, LoginRemovalTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private RemovedLoginSweep sweep;

    @Autowired
    private UsageDataRetention retention;

    @Autowired
    @Qualifier("emailTaskExecutor")
    private Executor emailTaskExecutor;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String suffix;
    private String ownerEmail;
    private String ownerToken;

    @BeforeEach
    void setUpHousehold() throws Exception {
        suffix = UUID.randomUUID().toString().substring(0, 8);
        ownerEmail = "owner-" + suffix + "@example.com";
        ownerToken = household(ownerEmail);
    }

    @AfterEach
    void letEmailsFinish() {
        EmailTestSupport.awaitEmailsIdle(emailTaskExecutor);
    }

    // ---- helpers ----

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    /** A Plus household (member logins are paid-only), returning the owner's token. */
    private String household(String email) throws Exception {
        String token = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Owner")
                .get("token").asText();
        mockMvc.perform(post("/api/auth/test/billing-plan")
                        .header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email)
                        .param("plan", "PLUS"))
                .andExpect(status().isNoContent());
        return token;
    }

    private long addPerson(String token, String name) throws Exception {
        return json(mockMvc.perform(post("/api/people")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", name)))))
                .get("id").asLong();
    }

    /** A person in {@code owner}'s household with a MEMBER login for {@code memberEmail}. */
    private long member(String owner, String token, String name, String memberEmail) throws Exception {
        long personId = addPerson(token, name);
        mockMvc.perform(post("/api/auth/test/member")
                        .header("X-E2E-Test-Key", TEST_KEY)
                        .param("ownerEmail", owner)
                        .param("personName", name)
                        .param("memberEmail", memberEmail)
                        .param("password", "password123"))
                .andExpect(status().isNoContent());
        return personId;
    }

    private void revoke(String token, long personId) throws Exception {
        mockMvc.perform(delete("/api/account/logins/" + personId).header("Authorization", bearer(token)))
                .andExpect(status().isNoContent());
    }

    /**
     * Runs the nightly sweep now. It holds its ShedLock for 23 hours, so a second direct call would be
     * silently skipped; the lock is EXPIRED first, never deleted (backend-core.md: a deleted shedlock
     * row makes the job skip every tick until restart).
     */
    private void sweepNow() {
        jdbc.update("UPDATE shedlock SET lock_until = DATEADD(minute, -1, SYSUTCDATETIME()) WHERE name = ?",
                "removedLoginSweep");
        sweep.sweep();
    }

    private boolean loginExists(String email) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE email = ?", Integer.class, email);
        return n != null && n > 0;
    }

    private void signUpRecord(String email, String ip, int daysAgo) {
        jdbc.update("INSERT INTO registration_events (email, event_type, ip_address, created_at) "
                + "VALUES (?, 'REGISTER_STARTED', ?, DATEADD(day, ?, SYSUTCDATETIME()))", email, ip, -daysAgo);
    }

    private int signUpRecordsNaming(String email) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM registration_events WHERE email = ?", Integer.class,
                email);
        return n == null ? 0 : n;
    }

    // ---- P3 ----

    @Test
    void removingTheLastHouseholdsLoginDeletesTheLoginAndKeepsThePersonAndTheirWorkouts() throws Exception {
        String email = "sam-" + suffix + "@example.com";
        long samPersonId = member(ownerEmail, ownerToken, "Sam", email);
        String samToken = json(mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("email", email, "password", "password123")))))
                .get("token").asText();
        long exerciseId = json(mockMvc.perform(post("/api/exercises")
                .header("Authorization", bearer(samToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", "Sam Curl " + suffix)))))
                .get("id").asLong();
        mockMvc.perform(post("/api/people/" + samPersonId + "/live-sets")
                        .header("Authorization", bearer(samToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                Map.of("exerciseId", exerciseId, "weight", 50, "reps", 8))))
                .andExpect(status().isOk());

        revoke(ownerToken, samPersonId);

        assertThat(loginExists(email)).isFalse();
        // The person, their set and their exercise all stay with the household.
        JsonNode history = json(mockMvc.perform(get("/api/people/" + samPersonId + "/history")
                .header("Authorization", bearer(ownerToken))).andExpect(status().isOk()));
        assertThat(history.toString()).contains("Sam Curl " + suffix);
        Integer exercises = jdbc.queryForObject("SELECT COUNT(*) FROM exercises WHERE id = ?", Integer.class,
                exerciseId);
        assertThat(exercises).isEqualTo(1);
    }

    @Test
    void aLoginAnotherHouseholdStillHasIsKept() throws Exception {
        String email = "two-" + suffix + "@example.com";
        long here = member(ownerEmail, ownerToken, "Taylor", email);
        String otherOwner = "other-" + suffix + "@example.com";
        member(otherOwner, household(otherOwner), "Taylor", email);

        revoke(ownerToken, here);

        assertThat(loginExists(email)).isTrue();
    }

    @Test
    void aLoginWithAnInvitationWaitingIsKeptUntilItExpiresThenTheSweepDeletesIt() throws Exception {
        String email = "quinn-" + suffix + "@example.com";
        long here = member(ownerEmail, ownerToken, "Quinn", email);
        String otherOwner = "inviter-" + suffix + "@example.com";
        String otherToken = household(otherOwner);
        long there = addPerson(otherToken, "Quinn");
        mockMvc.perform(post("/api/account/logins/" + there + "/invite")
                        .header("Authorization", bearer(otherToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email))))
                .andExpect(status().isOk());

        revoke(ownerToken, here);
        assertThat(loginExists(email)).isTrue();

        sweepNow();
        assertThat(loginExists(email)).isTrue();

        jdbc.update("UPDATE membership_invites SET expires_at = DATEADD(day, -1, SYSUTCDATETIME()) "
                + "WHERE email = ?", email);
        sweepNow();

        assertThat(loginExists(email)).isFalse();
    }

    @Test
    void anAdminLoginIsNeverDeleted() throws Exception {
        long here = member(ownerEmail, ownerToken, "Admin", ADMIN_EMAIL);

        revoke(ownerToken, here);
        sweepNow();

        assertThat(loginExists(ADMIN_EMAIL)).isTrue();
    }

    // ---- P4 ----

    @Test
    void aDeletedLoginsSignUpRecordsKeepTheirRowsWithoutTheAddressOrIp() throws Exception {
        String email = "records-" + suffix + "@example.com";
        long here = member(ownerEmail, ownerToken, "Morgan", email);
        signUpRecord(email, "203.0.113." + (suffix.hashCode() & 0x7f), 3);
        Integer before = jdbc.queryForObject("SELECT COUNT(*) FROM registration_events", Integer.class);

        revoke(ownerToken, here);

        assertThat(signUpRecordsNaming(email)).isZero();
        Integer withIp = jdbc.queryForObject("SELECT COUNT(*) FROM registration_events WHERE ip_address = ?",
                Integer.class, "203.0.113." + (suffix.hashCode() & 0x7f));
        assertThat(withIp).isZero();
        Integer after = jdbc.queryForObject("SELECT COUNT(*) FROM registration_events", Integer.class);
        assertThat(after).isGreaterThanOrEqualTo(before);
    }

    @Test
    void signUpRecordsOlderThanNinetyDaysArePruned() {
        String old = "old-" + suffix + "@example.com";
        String recent = "recent-" + suffix + "@example.com";
        signUpRecord(old, null, 120);
        signUpRecord(recent, null, 10);

        retention.prune();

        assertThat(signUpRecordsNaming(old)).isZero();
        assertThat(signUpRecordsNaming(recent)).isEqualTo(1);
    }
}
