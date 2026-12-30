package com.worktrac.backend.admin;

import com.worktrac.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.billing.BillingEvent;
import com.worktrac.backend.billing.BillingEventRepository;
import com.worktrac.backend.billing.BillingEventType;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import com.worktrac.backend.user.User;
import com.worktrac.backend.user.UserRepository;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Covers the whole admin RBAC surface in one Spring context/container (rather than one
// per concern) to keep CI runtime down -- see the "Test suite parallelization" pattern
// already established across this test suite. Methods are ordered because @Order(1)
// establishes the one admin identity every later test reuses (ADMIN_EMAIL can only be
// registered/confirmed once per running container, so it can't be repeated per method
// the way uniqueEmail() lets ordinary users be).
@AutoConfigureMockMvc
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@TestPropertySource(properties = "app.admin.emails=" + AdminAuthorizationTest.ADMIN_EMAIL)
class AdminAuthorizationTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, AdminAuthorizationTest.class);
    }

    static final String ADMIN_EMAIL = "admin-portal-test@example.com";

    private static final String[] ADMIN_ROUTES = {
            "/api/admin/overview", "/api/admin/accounts", "/api/admin/people",
            "/api/admin/pending-registrations", "/api/admin/health",
            "/api/admin/registration-events", "/api/admin/registration-alert-settings",
            "/api/admin/contact-messages", "/api/admin/library-videos", "/api/admin/logins",
            "/api/admin/errors", "/api/admin/page-views",
            // Duet loop 2: the Explore page (the Huddle login and which of its routines show).
            "/api/admin/explore", "/api/admin/turned-off-videos", "/api/admin/wanted-exercises"
    };

    // Real EmailService constructor builds a live Azure EmailClient -- mocked out so
    // registering test users never depends on a real ACS resource.
    @MockitoBean
    private EmailService emailService;

    @Autowired
    private BillingEventRepository billingEventRepository;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private com.worktrac.backend.user.PendingRegistrationRepository pendingRegistrationRepository;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AdminBootstrap adminBootstrap;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private com.worktrac.backend.billing.SubscriptionRepository subscriptionRepository;

    @Autowired
    private com.worktrac.backend.activity.LoginActivityRecorder loginActivityRecorder;

    @Autowired
    private com.worktrac.backend.admin.UsageDataRetention usageDataRetention;

    @Autowired
    private com.worktrac.backend.common.ServerErrorRecorder serverErrorRecorder;

    @Autowired
    private com.worktrac.backend.pageview.PageViewCounter pageViewCounter;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private static String adminToken;

    private String uniqueEmail(String label) {
        return label + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    private String login(String email, String password) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("email", email, "password", password));
        String response = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("token").asText();
    }

    @Test
    @Order(1)
    void bootstrapPromotesAlreadyRegisteredAdminAllowlistedUser() throws Exception {
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, ADMIN_EMAIL, "Admin");

        // confirmEmail never reconciles role -- only AuthService.login and AdminBootstrap do.
        User beforeBootstrap = userRepository.findByEmail(ADMIN_EMAIL).orElseThrow();
        assertEquals("USER", beforeBootstrap.getRole());

        adminBootstrap.run(new DefaultApplicationArguments());

        User afterBootstrap = userRepository.findByEmail(ADMIN_EMAIL).orElseThrow();
        assertEquals("ADMIN", afterBootstrap.getRole());

        // Mint a token reflecting the promoted role, reused by every later test in this class.
        adminToken = login(ADMIN_EMAIL, "password123");
    }

    @Test
    @Order(2)
    void unauthenticatedRequestsReturn401ForEveryAdminRoute() throws Exception {
        for (String route : ADMIN_ROUTES) {
            mockMvc.perform(get(route)).andExpect(status().isUnauthorized());
        }
    }

    @Test
    @Order(3)
    void nonAdminUserReceives403ForEveryAdminRoute() throws Exception {
        String email = uniqueEmail("plain-user");
        String token = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Plain")
                .get("token").asText();

        for (String route : ADMIN_ROUTES) {
            mockMvc.perform(get(route).header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden());
        }
    }

    @Test
    @Order(4)
    void adminCanReachOverviewAccountsPeopleAndHealth() throws Exception {
        mockMvc.perform(get("/api/admin/overview").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        String accountsResponse = mockMvc.perform(get("/api/admin/accounts").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertTrue(accountsResponse.contains(ADMIN_EMAIL));
        assertTrue(accountsResponse.contains("\"role\":\"ADMIN\""));

        String peopleResponse = mockMvc.perform(get("/api/admin/people").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertTrue(peopleResponse.contains("Admin"));
        assertTrue(peopleResponse.contains(ADMIN_EMAIL));

        mockMvc.perform(get("/api/admin/health").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
    }

    // The Overview's "pending" is sign-ups still waiting on a code. An expired one can never be
    // confirmed, so counting it overstated the number beside the Pending tab (which still LISTS
    // expired rows, marked, because they are diagnostic: Duet's regression run, 2026-12-18).
    @Test
    @Order(4)
    void overviewCountsOnlyPendingRegistrationsThatCanStillBeConfirmed() throws Exception {
        long before = pendingOnOverview();
        Instant now = Instant.now();
        String tag = UUID.randomUUID().toString().substring(0, 8);
        pendingRegistrationRepository.save(new com.worktrac.backend.user.PendingRegistration(
                "pending-live-" + tag + "@example.com", "Live", "Live", "x", "x", now.plusSeconds(3600), now));
        pendingRegistrationRepository.save(new com.worktrac.backend.user.PendingRegistration(
                "pending-expired-" + tag + "@example.com", "Gone", "Gone", "x", "x", now.minusSeconds(3600), now));

        assertEquals(before + 1, pendingOnOverview());
    }

    private long pendingOnOverview() throws Exception {
        String overview = mockMvc.perform(get("/api/admin/overview").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return new com.fasterxml.jackson.databind.ObjectMapper().readTree(overview).get("pendingRegistrations").asLong();
    }

    @Test
    @Order(5)
    void pendingRegistrationSurfacesInAdminListWithoutLeakingHashes() throws Exception {
        String email = uniqueEmail("still-pending");
        String registerBody = objectMapper.writeValueAsString(Map.of(
                "email", email, "password", "password123", "personName", "Pending"));
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(registerBody))
                .andExpect(status().isOk());

        String response = mockMvc.perform(get("/api/admin/pending-registrations")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertTrue(response.contains(email));
        assertFalse(response.contains("passwordHash"));
        assertFalse(response.contains("codeHash"));
    }

    @Test
    @Order(6)
    void crossAccountVisibilityAcrossMultipleHouseholds() throws Exception {
        String emailA = uniqueEmail("household-a");
        String emailB = uniqueEmail("household-b");
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, emailA, "Alex");
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, emailB, "Blair");

        String accountsResponse = mockMvc.perform(get("/api/admin/accounts").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        // Proves the admin endpoint bypasses the normal per-account scoping that keeps
        // one household from ever seeing another's data (see MultiTenancyIsolationTest).
        assertTrue(accountsResponse.contains(emailA));
        assertTrue(accountsResponse.contains(emailB));
        assertFalse(accountsResponse.contains("passwordHash"));

        String peopleResponse = mockMvc.perform(get("/api/admin/people").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertTrue(peopleResponse.contains("Alex"));
        assertTrue(peopleResponse.contains("Blair"));
    }

    @Test
    @Order(7)
    void loginDemotesUserNoLongerInAdminAllowlist() throws Exception {
        String email = uniqueEmail("stale-admin");
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Stale");

        // Simulates a user who was previously ADMIN (e.g. removed from ADMIN_EMAILS since)
        // -- directly flip the DB row, bypassing the app layer, the way a stale row from a
        // past deploy would look.
        User user = userRepository.findByEmail(email).orElseThrow();
        user.setRole("ADMIN");
        userRepository.save(user);

        String freshToken = login(email, "password123");

        String meResponse = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + freshToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertTrue(meResponse.contains("\"role\":\"USER\""));

        mockMvc.perform(get("/api/admin/overview").header("Authorization", "Bearer " + freshToken))
                .andExpect(status().isForbidden());
    }

    @Test
    @Order(8)
    void registrationAlertSettingsRoundTripRequiresAdminAndPersists() throws Exception {
        // PUT is the one mutating admin endpoint -- unauthenticated/non-admin must be rejected
        // exactly like every GET route above, not silently permitAll'd because it's a PUT.
        String updateBody = objectMapper.writeValueAsString(Map.of(
                "alertOnRegistrationConfirmed", true,
                "alertOnSendFailure", false,
                "alertOnDeliveryFailure", true,
                "alertOnContactMessage", false));

        mockMvc.perform(put("/api/admin/registration-alert-settings")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isUnauthorized());

        String nonAdminEmail = uniqueEmail("settings-non-admin");
        String nonAdminToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, nonAdminEmail, "NonAdmin")
                .get("token").asText();
        mockMvc.perform(put("/api/admin/registration-alert-settings")
                        .header("Authorization", "Bearer " + nonAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/admin/registration-alert-settings")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.alertOnRegistrationConfirmed").value(true))
                .andExpect(jsonPath("$.alertOnSendFailure").value(false))
                .andExpect(jsonPath("$.alertOnDeliveryFailure").value(true))
                .andExpect(jsonPath("$.alertOnContactMessage").value(false));

        mockMvc.perform(get("/api/admin/registration-alert-settings").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.alertOnRegistrationConfirmed").value(true))
                .andExpect(jsonPath("$.alertOnSendFailure").value(false))
                .andExpect(jsonPath("$.alertOnDeliveryFailure").value(true))
                .andExpect(jsonPath("$.alertOnContactMessage").value(false));
    }

    @Test
    @Order(9)
    void registrationEventsSurfaceRegisterStartedWithoutLeakingHashesOrCodes() throws Exception {
        String email = uniqueEmail("activity-feed");
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                Map.of("email", email, "password", "password123", "personName", "Feed"))))
                .andExpect(status().isOk());

        String response = mockMvc.perform(get("/api/admin/registration-events")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertTrue(response.contains(email));
        assertTrue(response.contains("REGISTER_STARTED"));
        assertFalse(response.contains("passwordHash"));
        assertFalse(response.contains("codeHash"));
    }

    // The two comp routes are the portal's third sanctioned write, and the most privileged thing it
    // can do -- so they get the same 401/403/success gauntlet the alert-settings PUT gets.
    // ADMIN_ROUTES above only drives GETs, which is why these need their own block rather than a
    // new entry in that array.
    @Test
    @Order(10)
    void grantingAPlanIsRefusedForEveryoneButAnAdmin() throws Exception {
        long accountId = anyAccountId();
        String body = objectMapper.writeValueAsString(Map.of("plan", "PLUS", "note", "authorization test"));

        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(delete("/api/admin/accounts/" + accountId + "/comp"))
                .andExpect(status().isUnauthorized());

        String nonAdminEmail = uniqueEmail("comp-non-admin");
        String nonAdminToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, nonAdminEmail, "NonAdmin")
                .get("token").asText();

        // The whole point of this test: an ordinary authenticated user -- including one who owns a
        // household of their own -- must not be able to hand anybody a paid plan.
        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + nonAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + nonAdminToken))
                .andExpect(status().isForbidden());

        // Least of all their OWN household, which is the version of this attack somebody would
        // actually try. Asserting no audit row proves the refusal happened before any write.
        long theirAccountId = accountIdForOwner(nonAdminEmail);
        mockMvc.perform(post("/api/admin/accounts/" + theirAccountId + "/comp")
                        .header("Authorization", "Bearer " + nonAdminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isForbidden());
        assertTrue(billingEventRepository.findByAccountIdOrderByCreatedAtDesc(theirAccountId).isEmpty());

        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isNoContent());
    }

    @Test
    @Order(11)
    void theAuditTrailNamesTheAuthenticatedAdminAndIgnoresASelfReportedOne() throws Exception {
        long accountId = anyAccountId();

        // A caller trying to write somebody else's name into the audit trail. AdminCompRequest has
        // no such field and Spring Boot's Jackson ignores unknown properties, so this is accepted as
        // an ordinary grant -- and must still be recorded against the TOKEN's identity. If an
        // actorEmail field were ever added to that record, this test is what should start failing.
        String spoofed = objectMapper.writeValueAsString(Map.of(
                "plan", "PLUS",
                "note", "audit test",
                "actorEmail", "someone-else@example.com"));

        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(spoofed))
                .andExpect(status().isNoContent());

        List<BillingEvent> audit = billingEventRepository.findByAccountIdOrderByCreatedAtDesc(accountId);
        BillingEvent granted = audit.stream()
                .filter(e -> e.getEventType() == BillingEventType.COMP_GRANTED)
                .findFirst().orElseThrow();
        assertTrue(granted.getDetail().contains(ADMIN_EMAIL));
        assertFalse(granted.getDetail().contains("someone-else@example.com"));

        // Free is not a grant -- removing one is DELETE, and it has its own audit event.
        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("plan", "FREE"))))
                .andExpect(status().isBadRequest());

        // A tier this build does not know is refused, never guessed at.
        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("plan", "ENTERPRISE"))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(delete("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isNoContent());
        assertTrue(billingEventRepository.findByAccountIdOrderByCreatedAtDesc(accountId).stream()
                .anyMatch(e -> e.getEventType() == BillingEventType.COMP_REVOKED));
    }

    // The how-to video curation queue: every library exercise without a video to show, and why.
    // Read-only. A video the daily check hid is listed with its dead id, so it can be replaced.
    @Test
    @Order(12)
    void theVideosTabListsLibraryExercisesWithNoVideoToShow() throws Exception {
        jdbcTemplate.update("""
                UPDATE v SET status = 'unavailable' FROM exercise_videos v
                JOIN exercises e ON e.id = v.exercise_id
                WHERE e.account_id IS NULL AND e.name = 'Barbell Bench Press'
                """);
        // Since V120 (2026-11-30) every library exercise has a video, so the "never found one" case
        // needs a library row of its own, removed again below.
        jdbcTemplate.update("INSERT INTO exercises (account_id, name) VALUES (NULL, 'Zorp Library Curl')");
        try {
            var body = objectMapper.readTree(mockMvc.perform(get("/api/admin/library-videos")
                            .header("Authorization", "Bearer " + adminToken))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());

            int library = body.get("libraryCount").asInt();
            int withVideo = body.get("withVideoCount").asInt();
            assertEquals(library - withVideo, body.get("missing").size(),
                    "every library exercise is either counted as having a video or listed as missing one");

            Map<String, com.fasterxml.jackson.databind.JsonNode> byName = new java.util.HashMap<>();
            body.get("missing").forEach(row -> byName.put(row.get("name").asText(), row));
            assertEquals("none", byName.get("Zorp Library Curl").get("reason").asText(),
                    "an exercise no video was ever found for");
            var hidden = byName.get("Barbell Bench Press");
            assertEquals("unavailable", hidden.get("reason").asText(), "a video the check hid");
            assertEquals(11, hidden.get("videoId").asText().length(), "with the dead id, to replace it");
            assertFalse(byName.containsKey("Close-Grip Dumbbell Press"), "an exercise WITH a video is not listed");
        } finally {
            jdbcTemplate.update("""
                    UPDATE v SET status = 'active' FROM exercise_videos v
                    JOIN exercises e ON e.id = v.exercise_id
                    WHERE e.account_id IS NULL AND e.name = 'Barbell Bench Press'
                    """);
            jdbcTemplate.update("DELETE FROM exercises WHERE account_id IS NULL AND name = 'Zorp Library Curl'");
        }
    }

    private long anyAccountId() throws Exception {
        return objectMapper.readTree(adminAccountsJson()).get(0).get("id").asLong();
    }

    private long accountIdForOwner(String email) throws Exception {
        for (var row : objectMapper.readTree(adminAccountsJson())) {
            if (email.equals(row.get("userEmail").asText())) {
                return row.get("id").asLong();
            }
        }
        throw new AssertionError("no household found for " + email);
    }

    private String adminAccountsJson() throws Exception {
        return mockMvc.perform(get("/api/admin/accounts").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    // In-App Purchase: support must see at a glance whether a household pays Stripe or Apple, and
    // whether an App Store subscription is a real one or App Review's sandbox purchase. A comp is
    // refused for it (only the subscriber can cancel an App Store subscription), and the grantable
    // flag says so before the admin tries.
    @Test
    @Order(13)
    void anAppStoreHouseholdShowsItsSourceEnvironmentAndCannotBeComped() throws Exception {
        String email = uniqueEmail("app-store");
        com.fasterxml.jackson.databind.JsonNode registration = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                email, "Apple");
        long accountId = registration.get("account").get("id").asLong();
        var subscription = subscriptionRepository.findByAccountId(accountId).orElseThrow();
        subscription.setBillingSource(com.worktrac.backend.billing.BillingSource.APP_STORE);
        subscription.setStoreSubscriptionId("2000000999");
        subscription.setStoreEnvironment(com.worktrac.backend.billing.store.StoreEnvironment.SANDBOX);
        subscription.setStatus(com.worktrac.backend.billing.SubscriptionStatus.ACTIVE);
        subscription.setPlan(com.worktrac.backend.billing.BillingPlan.PLUS);
        subscription.setCurrentPeriodEnd(java.time.Instant.now().plusSeconds(3600));
        subscriptionRepository.save(subscription);

        com.fasterxml.jackson.databind.JsonNode accounts = objectMapper.readTree(mockMvc.perform(get("/api/admin/accounts")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        com.fasterxml.jackson.databind.JsonNode row = null;
        for (com.fasterxml.jackson.databind.JsonNode candidate : accounts) {
            if (candidate.get("id").asLong() == accountId) {
                row = candidate;
            }
        }
        assertTrue(row != null, "the household is listed");
        assertEquals("APP_STORE", row.get("billingSource").asText());
        assertEquals("SANDBOX", row.get("storeEnvironment").asText());
        assertEquals("2000000999", row.get("storeSubscriptionId").asText());
        assertEquals("PLUS", row.get("plan").asText());
        assertFalse(row.get("compGrantable").asBoolean());

        mockMvc.perform(post("/api/admin/accounts/" + accountId + "/comp")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("plan", "PRO", "band", "STARTER"))))
                .andExpect(status().isConflict());
    }

    // The usage numbers the Accounts, People, Logins and Overview tabs show, end to end: real API
    // calls create the routine and the exercise, and the activity row comes from the request filter
    // itself rather than being inserted by the test.
    @Test
    @Order(14)
    void usageNumbersCoverSignInMethodsActivityRoutinesAndCustomExercises() throws Exception {
        String email = uniqueEmail("usage");
        com.fasterxml.jackson.databind.JsonNode registration = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, email, "Uma");
        String token = registration.get("token").asText();
        long accountId = registration.get("account").get("id").asLong();
        long personId = registration.get("person").get("id").asLong();
        long userId = userRepository.findByEmail(email).orElseThrow().getId();
        String googleSubject = "google-subject-" + UUID.randomUUID();
        loginActivityRecorder.forgetForTests();

        long exerciseId = objectMapper.readTree(mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .header("X-Huddle-Client", "ios/1.5.0+46")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Usage Exercise " + userId))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();
        mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token)
                        .header("X-Huddle-Client", "ios/1.5.0+46")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "name", "Usage Routine", "exercises", List.of(Map.of("exerciseId", exerciseId))))))
                .andExpect(status().isOk());
        jdbcTemplate.update("""
                INSERT INTO user_identities (user_id, provider, subject, email_at_link, created_at, last_used_at)
                VALUES (?, 'GOOGLE', ?, ?, GETDATE(), GETDATE())
                """, userId, googleSubject, email);
        loginActivityRecorder.awaitIdle(Duration.ofSeconds(10));

        com.fasterxml.jackson.databind.JsonNode account = findById(get("/api/admin/accounts"), "id", accountId);
        assertEquals(1, account.get("routineCount").asLong());
        assertEquals(1, account.get("customExerciseCount").asLong());
        assertEquals(1, account.get("passwordLoginCount").asLong());
        assertEquals(1, account.get("googleLoginCount").asLong());
        assertEquals(0, account.get("appleLoginCount").asLong());
        assertEquals(1, account.get("activeDaysLast30").asLong());
        assertFalse(account.get("lastSeenOn").isNull(), "the filter recorded today's activity");
        assertTrue(account.get("platformsLast30").toString().contains("IOS"));

        String loginsBody = mockMvc.perform(get("/api/admin/logins").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        // Curated: whether a password exists, never the hash; which providers, never their subjects.
        assertFalse(loginsBody.contains("passwordHash"));
        assertFalse(loginsBody.contains(googleSubject));
        com.fasterxml.jackson.databind.JsonNode login = findById(get("/api/admin/logins"), "userId", userId);
        assertEquals(email, login.get("email").asText());
        assertEquals("OWNER", login.get("accountRole").asText());
        assertEquals("[\"PASSWORD\",\"GOOGLE\"]", login.get("signInMethods").toString());
        assertFalse(login.get("googleLastUsedAt").isNull());
        assertEquals("ios/1.5.0+46", login.get("latestClientBuild").asText());
        assertEquals(1, login.get("customExercisesCreated").asLong());
        assertEquals(1, login.get("activeDaysLast30").asLong());

        com.fasterxml.jackson.databind.JsonNode person = findById(get("/api/admin/people"), "id", personId);
        assertEquals(1, person.get("routineCount").asLong());
        assertEquals(0, person.get("sessionCount").asLong());
        assertEquals(email, person.get("ownLoginEmail").asText());

        com.fasterxml.jackson.databind.JsonNode overview = objectMapper.readTree(mockMvc.perform(get("/api/admin/overview")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertTrue(overview.get("googleLogins").asLong() >= 1);
        assertTrue(overview.get("accountsWithRoutines").asLong() >= 1);
        assertTrue(overview.get("accountsWithCustomExercises").asLong() >= 1);
        assertTrue(overview.get("activeLoginsToday").asLong() >= 1);
        assertTrue(overview.get("activeLoginsByPlatformLast30Days").get("IOS").asLong() >= 1);
        assertTrue(overview.get("accountsWithoutWorkouts").asLong() >= 1, "this household has logged nothing");
        long planTotal = 0;
        for (com.fasterxml.jackson.databind.JsonNode count : overview.get("accountsByPlan")) {
            planTotal += count.asLong();
        }
        assertEquals(overview.get("totalAccounts").asLong(), planTotal, "every household has exactly one plan");
    }

    @Test
    @Order(15)
    void activityOlderThanTheRetentionWindowIsPruned() {
        long userId = userRepository.findByEmail(ADMIN_EMAIL).orElseThrow().getId();
        java.time.LocalDate old = java.time.LocalDate.now(java.time.ZoneOffset.UTC).minusDays(401);
        java.time.LocalDate kept = old.plusDays(2);
        jdbcTemplate.update("INSERT INTO login_activity_days (user_id, activity_date, platform) VALUES (?, ?, 'WEB')",
                userId, old);
        jdbcTemplate.update("INSERT INTO login_activity_days (user_id, activity_date, platform) VALUES (?, ?, 'WEB')",
                userId, kept);

        jdbcTemplate.update("INSERT INTO page_view_days (view_date, source, page, referrer_host, views) VALUES (?, 'MARKETING', '/', '', 3)", old);
        jdbcTemplate.update("INSERT INTO page_view_days (view_date, source, page, referrer_host, views) VALUES (?, 'MARKETING', '/', '', 3)", kept);
        java.time.LocalDateTime oldError = java.time.LocalDateTime.now(java.time.ZoneOffset.UTC).minusDays(31);
        java.time.LocalDateTime keptError = java.time.LocalDateTime.now(java.time.ZoneOffset.UTC).minusDays(29);
        jdbcTemplate.update("INSERT INTO server_errors (occurred_at, kind, status, route) VALUES (?, 'SERVER', 500, '/retention-old')", oldError);
        jdbcTemplate.update("INSERT INTO server_errors (occurred_at, kind, status, route) VALUES (?, 'SERVER', 500, '/retention-kept')", keptError);

        usageDataRetention.prune();

        String count = "SELECT COUNT(*) FROM login_activity_days WHERE user_id = ? AND activity_date = ?";
        assertEquals(0, jdbcTemplate.queryForObject(count, Integer.class, userId, old));
        assertEquals(1, jdbcTemplate.queryForObject(count, Integer.class, userId, kept));
        String pageCount = "SELECT COUNT(*) FROM page_view_days WHERE view_date = ?";
        assertEquals(0, jdbcTemplate.queryForObject(pageCount, Integer.class, old));
        assertEquals(1, jdbcTemplate.queryForObject(pageCount, Integer.class, kept));
        String errorCount = "SELECT COUNT(*) FROM server_errors WHERE route = ?";
        assertEquals(0, jdbcTemplate.queryForObject(errorCount, Integer.class, "/retention-old"));
        assertEquals(1, jdbcTemplate.queryForObject(errorCount, Integer.class, "/retention-kept"));
        jdbcTemplate.update("DELETE FROM server_errors WHERE route = '/retention-kept'");
    }

    private com.fasterxml.jackson.databind.JsonNode findById(
            org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
            String idField, long id) throws Exception {
        com.fasterxml.jackson.databind.JsonNode rows = objectMapper.readTree(mockMvc.perform(
                        request.header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        for (com.fasterxml.jackson.databind.JsonNode row : rows) {
            if (row.get(idField).asLong() == id) {
                return row;
            }
        }
        throw new AssertionError("no row with " + idField + " = " + id);
    }

    // The Errors tab end to end: what the recorder keeps is what the portal shows, grouped by kind,
    // endpoint and exception, with ids in the route replaced and the signed-in login named.
    @Test
    @Order(16)
    void theErrorsTabGroupsRecordedServerErrors() throws Exception {
        long userId = userRepository.findByEmail(ADMIN_EMAIL).orElseThrow().getId();
        org.springframework.mock.web.MockHttpServletRequest failing =
                new org.springframework.mock.web.MockHttpServletRequest("POST", "/api/people/42/live-sets");
        org.slf4j.MDC.put(com.worktrac.backend.security.RequestDiagnosticsFilter.CORRELATION_ID_MDC_KEY, "cid-errors-test");
        org.slf4j.MDC.put(com.worktrac.backend.security.RequestDiagnosticsFilter.USER_ID_MDC_KEY, String.valueOf(userId));
        try {
            for (int i = 0; i < 3; i++) {
                serverErrorRecorder.record(com.worktrac.backend.common.ServerErrorRecorder.Kind.DATABASE, 503, failing,
                        new org.springframework.dao.QueryTimeoutException("Query timed out after 10s"));
            }
        } finally {
            org.slf4j.MDC.clear();
        }
        serverErrorRecorder.awaitIdle(Duration.ofSeconds(10));

        com.fasterxml.jackson.databind.JsonNode errors = objectMapper.readTree(mockMvc.perform(get("/api/admin/errors")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertTrue(errors.get("last24Hours").asLong() >= 3);
        com.fasterxml.jackson.databind.JsonNode group = null;
        for (com.fasterxml.jackson.databind.JsonNode candidate : errors.get("groups")) {
            if ("/api/people/{id}/live-sets".equals(candidate.get("route").asText())) {
                group = candidate;
            }
        }
        assertTrue(group != null, "the failures are grouped under the route with its id replaced");
        assertEquals("DATABASE", group.get("kind").asText());
        assertEquals(3, group.get("total").asLong());
        assertEquals(503, group.get("latestStatus").asInt());
        assertTrue(group.get("latestMessage").asText().contains("Query timed out"));
        com.fasterxml.jackson.databind.JsonNode latest = errors.get("recent").get(0);
        assertEquals("cid-errors-test", latest.get("correlationId").asText());
        assertEquals(ADMIN_EMAIL, latest.get("userEmail").asText());
    }

    // The Pages tab end to end, through the real security chain: an anonymous beacon from another
    // origin is accepted (no CORS claims /public/**), an allowlisted page counts once per beacon with
    // its referrer's host, and a page off the allowlist or a crawler counts nothing.
    @Test
    @Order(17)
    void anonymousPageBeaconsAreCountedForAllowlistedPagesOnly() throws Exception {
        String beacon = "{\"source\":\"MARKETING\",\"page\":\"/pricing.html\",\"referrer\":\"https://www.Google.com/search?q=huddle\"}";
        for (int i = 0; i < 2; i++) {
            mockMvc.perform(post("/public/page-views")
                            .header("Origin", "https://marketing.example")
                            .header("User-Agent", "Mozilla/5.0 (iPhone)")
                            .contentType(MediaType.TEXT_PLAIN)
                            .content(beacon))
                    .andExpect(status().isNoContent());
        }
        mockMvc.perform(post("/public/page-views")
                        .header("User-Agent", "Mozilla/5.0")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("{\"source\":\"MARKETING\",\"page\":\"/wp-admin\"}"))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/public/page-views")
                        .header("User-Agent", "Googlebot/2.1")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content(beacon))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/public/page-views")
                        .header("User-Agent", "Mozilla/5.0")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("{\"source\":\"APP\",\"page\":\"/register\"}"))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/public/page-views")
                        .header("User-Agent", "Mozilla/5.0")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("not json at all"))
                .andExpect(status().isNoContent());
        pageViewCounter.awaitIdle(Duration.ofSeconds(10));

        com.fasterxml.jackson.databind.JsonNode pages = objectMapper.readTree(mockMvc.perform(get("/api/admin/page-views")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        long pricingToday = -1;
        long registerToday = -1;
        for (com.fasterxml.jackson.databind.JsonNode page : pages.get("pages")) {
            if ("/pricing".equals(page.get("page").asText())) {
                pricingToday = page.get("today").asLong();
            }
            if ("/register".equals(page.get("page").asText())) {
                registerToday = page.get("today").asLong();
            }
            assertFalse(page.get("page").asText().contains("wp-admin"));
        }
        assertEquals(2, pricingToday, "two beacons, two views; the crawler's is ignored");
        assertEquals(1, registerToday);
        assertEquals("google.com", pages.get("referrers").get(0).get("host").asText());
        assertEquals(2, pages.get("referrers").get(0).get("views").asLong());
        assertTrue(pages.get("funnel").get("signUpPageViews").asLong() >= 1);
        // Nothing anyone could be identified by is stored with a count.
        Integer columns = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('page_view_days')", Integer.class);
        assertEquals(5, columns, "view_date, source, page, referrer_host, views -- and nothing else");
    }

    // A referrer is whatever the caller sends, so only listed sites are kept by name. Invented hosts
    // become one "other" row between them, never a row (and a top-referrers line) each.
    @Test
    @Order(18)
    void anUnlistedReferrerIsCountedAsOther() throws Exception {
        for (String spam : List.of("https://spam-one.example/", "https://spam-two.example/", "https://spam-three.example/")) {
            mockMvc.perform(post("/public/page-views")
                            .header("User-Agent", "Mozilla/5.0")
                            .contentType(MediaType.TEXT_PLAIN)
                            .content("{\"source\":\"MARKETING\",\"page\":\"/\",\"referrer\":\"" + spam + "\"}"))
                    .andExpect(status().isNoContent());
        }
        pageViewCounter.awaitIdle(Duration.ofSeconds(10));

        Integer spamRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM page_view_days WHERE referrer_host LIKE '%spam%'", Integer.class);
        assertEquals(0, spamRows);
        Long other = jdbcTemplate.queryForObject(
                "SELECT SUM(views) FROM page_view_days WHERE referrer_host = 'other' AND page = '/'", Long.class);
        assertEquals(3L, other);
    }

    // Spring's own request failures are the caller's mistake: they answer their real 4xx and are not
    // kept in the Errors tab. Before, each became a 500 and a server_errors row, so a script sending
    // a malformed Content-Type to the anonymous beacon could fill the table and bury real errors.
    @Test
    @Order(19)
    void aMalformedRequestAnswersItsOwn4xxAndIsNotRecordedAsAServerError() throws Exception {
        serverErrorRecorder.awaitIdle(Duration.ofSeconds(10));
        Integer before = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM server_errors", Integer.class);

        mockMvc.perform(post("/public/page-views")
                        .header("User-Agent", "Mozilla/5.0")
                        .header("Content-Type", "not a media type")
                        .content("{}"))
                .andExpect(status().is4xxClientError());
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/admin/page-views")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("Allow", org.hamcrest.Matchers.containsString("GET")));
        mockMvc.perform(get("/api/admin/no-such-route").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isNotFound());

        serverErrorRecorder.awaitIdle(Duration.ofSeconds(10));
        assertEquals(before, jdbcTemplate.queryForObject("SELECT COUNT(*) FROM server_errors", Integer.class));
    }

    // The morning check: how many households are past due, set to end, or comped, without scanning
    // the Accounts table. A Pro row also says how full its band is, the same "everyone but the
    // owner" count the household's own billing screen uses.
    @Test
    @Order(21)
    void overviewNamesHouseholdsThatNeedALookAndAProRowCountsClientsUsed() throws Exception {
        com.fasterxml.jackson.databind.JsonNode before = overview();

        String practiceEmail = uniqueEmail("practice-full");
        com.fasterxml.jackson.databind.JsonNode practice = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, practiceEmail, "Coach");
        long practiceId = practice.get("account").get("id").asLong();
        mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + practice.get("token").asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Client One"))))
                .andExpect(status().isOk());
        jdbcTemplate.update("""
                UPDATE subscriptions
                SET status = 'PAST_DUE', billing_plan = 'PRO', client_seats = 40,
                    billing_interval = 'YEAR', billing_source = 'STRIPE',
                    stripe_customer_id = 'cus_attention', comped = 0, cancel_at_period_end = 0
                WHERE account_id = ?
                """, practiceId);

        String endingEmail = uniqueEmail("ending");
        long endingId = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, endingEmail, "Ending").get("account").get("id").asLong();
        jdbcTemplate.update("""
                UPDATE subscriptions
                SET status = 'ACTIVE', billing_plan = 'PLUS', cancel_at_period_end = 1,
                    current_period_end = DATEADD(day, 10, SYSUTCDATETIME()), comped = 0
                WHERE account_id = ?
                """, endingId);

        String compEmail = uniqueEmail("comp-count");
        long compId = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, compEmail, "Comped").get("account").get("id").asLong();
        jdbcTemplate.update("""
                UPDATE subscriptions
                SET comped = 1, comped_plan = 'PLUS', billing_plan = 'PLUS', status = 'FREE',
                    cancel_at_period_end = 0
                WHERE account_id = ?
                """, compId);

        com.fasterxml.jackson.databind.JsonNode practiceRow = findById(get("/api/admin/accounts"), "id", practiceId);
        assertEquals(2, practiceRow.get("peopleCount").asLong());
        assertEquals(1, practiceRow.get("clientCount").asInt(), "the owner does not spend a client seat");
        assertEquals(40, practiceRow.get("clientSeats").asInt());
        assertTrue(findById(get("/api/admin/accounts"), "id", endingId).get("clientCount").isNull(),
                "a household tier has no seats to count");

        com.fasterxml.jackson.databind.JsonNode after = overview();
        assertEquals(before.get("pastDueAccounts").asLong() + 1, after.get("pastDueAccounts").asLong());
        assertEquals(before.get("cancelingAccounts").asLong() + 1, after.get("cancelingAccounts").asLong());
        assertEquals(before.get("compedAccounts").asLong() + 1, after.get("compedAccounts").asLong());
    }

    private com.fasterxml.jackson.databind.JsonNode overview() throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/admin/overview")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    @Test
    @Order(20)
    void earlyAccessIsSwitchedPerHouseholdByAnAdminOnly() throws Exception {
        String ownerEmail = uniqueEmail("early-access");
        String ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Early")
                .get("token").asText();
        long accountId = accountIdForOwner(ownerEmail);
        String on = objectMapper.writeValueAsString(Map.of("enabled", true));

        // Not even a household's own owner may switch it on for themselves.
        mockMvc.perform(put("/api/admin/accounts/" + accountId + "/early-access/family_routines")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON).content(on))
                .andExpect(status().isForbidden());
        // An unknown feature or household is a 404, like every other admin lookup.
        mockMvc.perform(put("/api/admin/accounts/" + accountId + "/early-access/no_such_feature")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON).content(on))
                .andExpect(status().isNotFound());
        mockMvc.perform(put("/api/admin/accounts/999999999/early-access/family_routines")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON).content(on))
                .andExpect(status().isNotFound());

        // A RELEASED feature (all three, since 2.6) has no switch in the portal's list: it is on for every
        // household. The admin's write is still accepted (harmless), so un-releasing it later finds
        // each household's switch where it was left.
        assertTrue(earlyAccessRow(accountId).isEmpty());
        mockMvc.perform(put("/api/admin/accounts/" + accountId + "/early-access/family_routines")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON).content(on))
                .andExpect(status().isNoContent());
        assertFalse(earlyAccessRow(accountId).has("family_routines"));
        // ...and the household's app is told it is on, switch or no switch, on its /me.
        mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + ownerToken))
                .andExpect(jsonPath("$.account.earlyAccess[0]").value("family_routines"))
                .andExpect(jsonPath("$.account.earlyAccess[1]").value("timed_routines"))
                .andExpect(jsonPath("$.account.earlyAccess[2]").value("programs"));
    }

    // What Huddle does when somebody reports what came with a shared routine (Nate, 2026-12-28): both are the admin's
    // alone, and who did it is the login, never the request.
    @Test
    @Order(23)
    void aReportedVideoIsTurnedOffAndAHouseholdsSharingByAnAdminOnly() throws Exception {
        String ownerEmail = uniqueEmail("sharing-off");
        String ownerToken = RegistrationTestSupport
                .registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Sharer")
                .get("token").asText();
        String sharing = "/api/admin/accounts/" + accountIdForOwner(ownerEmail) + "/sharing";
        String videos = "/api/admin/turned-off-videos";
        String link = "{\"video\":\"https://youtu.be/aqz-KE-bpKQ?t=9\",\"turnedOffBy\":\"somebody@example.com\"}";
        String off = "{\"off\":true}";

        mockMvc.perform(put(sharing).header("Authorization", "Bearer " + ownerToken)
                .contentType(MediaType.APPLICATION_JSON).content(off)).andExpect(status().isForbidden());
        mockMvc.perform(post(videos).header("Authorization", "Bearer " + ownerToken)
                .contentType(MediaType.APPLICATION_JSON).content(link)).andExpect(status().isForbidden());
        mockMvc.perform(delete(videos + "/aqz-KE-bpKQ").header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post(videos).header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON).content(link)).andExpect(status().isNoContent());
        mockMvc.perform(get(videos).header("Authorization", "Bearer " + adminToken))
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].videoId").value("aqz-KE-bpKQ"))
                .andExpect(jsonPath("$[0].turnedOffBy").value(ADMIN_EMAIL));
        mockMvc.perform(post(videos).header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON).content("{\"video\":\"hello\"}")).andExpect(status().isBadRequest());
        mockMvc.perform(delete(videos + "/aqz-KE-bpKQ").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isNoContent());
        mockMvc.perform(get(videos).header("Authorization", "Bearer " + adminToken))
                .andExpect(jsonPath("$.length()").value(0));

        assertFalse(sharingOff(ownerEmail));
        mockMvc.perform(put(sharing).header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON).content(off)).andExpect(status().isNoContent());
        assertTrue(sharingOff(ownerEmail));
        mockMvc.perform(put("/api/admin/accounts/999999999/sharing").header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON).content(off)).andExpect(status().isNotFound());
    }

    private boolean sharingOff(String ownerEmail) throws Exception {
        long accountId = accountIdForOwner(ownerEmail);
        for (var row : objectMapper.readTree(adminAccountsJson())) {
            if (row.get("id").asLong() == accountId) {
                return row.get("sharingOff").asBoolean();
            }
        }
        throw new AssertionError("no household " + accountId);
    }

    // First workout by sign-up month. March 2020 holds nobody else, so every count here is exact.
    @Test
    @Order(22)
    void firstWorkoutsAreCountedBySignUpMonthFromTheDayTheyWereSaved() throws Exception {
        Instant signedUp = Instant.parse("2020-03-10T12:00:00Z");
        long exercise = jdbcTemplate.queryForObject("SELECT TOP(1) id FROM exercises WHERE account_id IS NULL", Long.class);
        // Within 7 days: the last second counts, and so does a workout dated before the sign-up.
        workout(householdSince(signedUp), signedUp.plus(Duration.ofDays(7)).minusSeconds(1), null, null, exercise);
        workout(householdSince(signedUp), signedUp.plusSeconds(600), signedUp.minus(Duration.ofDays(30)), null, exercise);
        // Later: day 7 on.
        workout(householdSince(signedUp), signedUp.plus(Duration.ofDays(7)), null, null, exercise);
        // Not logged: nothing, a workout with no sets, and an import.
        householdSince(signedUp);
        workout(householdSince(signedUp), signedUp.plusSeconds(600), null, null, null);
        long imported = householdSince(signedUp);
        jdbcTemplate.update("""
                INSERT INTO import_batches (person_id, created_by_user_id, set_count, session_count, skipped_duplicate_count)
                SELECT p.id, m.user_id, 1, 1, 0
                FROM people p JOIN account_memberships m ON m.account_id = p.account_id WHERE p.account_id = ?
                """, imported);
        long batch = jdbcTemplate.queryForObject(
                "SELECT b.id FROM import_batches b JOIN people p ON p.id = b.person_id WHERE p.account_id = ?",
                Long.class, imported);
        workout(imported, signedUp.plusSeconds(600), null, batch, exercise);

        // Signed up just now and already logging: too new to be in the share either way.
        String email = uniqueEmail("firstworkout-new");
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "New");
        workout(accountIdForOwner(email), Instant.now(), null, null, exercise);

        // Huddle's own: a starner.co owner's household is left out and counted as left out.
        com.fasterxml.jackson.databind.JsonNode before = firstWorkouts();
        String ownEmail = "first-workout-own-" + System.nanoTime() + "@starner.co";
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownEmail, "Own");
        com.fasterxml.jackson.databind.JsonNode after = firstWorkouts();
        assertEquals(before.get("excludedHouseholds").asLong() + 1, after.get("excludedHouseholds").asLong());
        assertEquals(before.get("months"), after.get("months"));

        com.fasterxml.jackson.databind.JsonNode march = null;
        for (var month : after.get("months")) {
            if ("2020-03".equals(month.get("month").asText())) {
                march = month;
            }
            assertEquals(month.get("newHouseholds").asLong(),
                    month.get("tooNew").asLong() + month.get("within7Days").asLong()
                            + month.get("later").asLong() + month.get("never").asLong());
        }
        assertEquals(6, march.get("newHouseholds").asLong());
        assertEquals(0, march.get("tooNew").asLong());
        assertEquals(2, march.get("within7Days").asLong());
        assertEquals(1, march.get("later").asLong());
        assertEquals(3, march.get("never").asLong());
        // Newest month first. Everyone else in this class signed up just now, so they are all too new.
        com.fasterxml.jackson.databind.JsonNode newest = after.get("months").get(0);
        assertTrue(newest.get("tooNew").asLong() >= 1);
        assertEquals(0, newest.get("within7Days").asLong());
    }

    // What Nate was promised (2026-12-29): a name shows only once three households have added it, and nobody is named.
    @Test
    void anExercisePeopleAddedShowsOnlyOnceThreeHouseholdsWantIt() throws Exception {
        com.fasterxml.jackson.databind.JsonNode before = wantedExercises();
        long[] homes = new long[4];
        for (int i = 0; i < homes.length; i++) {
            homes[i] = household("wanted-" + i + "-" + System.nanoTime() + "@example.com");
        }
        long own = household("wanted-own-" + System.nanoTime() + "@starner.co");

        // Three spellings of one exercise are one row, under the spelling most of them used.
        addExercise(homes[0], "Zorpling Press");
        addExercise(homes[1], "Zorpling Press");
        addExercise(homes[2], "zorplng presses");
        // Two households, however often one of them adds it, however it is deleted, copied or tried by Huddle itself.
        addExercise(homes[0], "Dr. Quill's knee thing");
        addExercise(homes[0], "Dr Quills Knee Thing");
        addExercise(homes[1], "Dr. Quill's knee thing");
        jdbcTemplate.update("UPDATE exercises SET is_deleted = 1 WHERE id = ?", addExercise(homes[2], "Dr. Quill's knee thing"));
        addExercise(own, "Dr. Quill's knee thing");
        long original = jdbcTemplate.queryForObject("SELECT MIN(id) FROM exercises WHERE account_id = ?", Long.class, homes[0]);
        jdbcTemplate.update("INSERT INTO exercise_sources (exercise_id, source_exercise_id, link) VALUES (?, ?, 'follows')",
                addExercise(homes[3], "Dr. Quill's knee thing"), original);
        // The three things there are to do, and nothing to do for a name Huddle already has.
        for (int i = 0; i < 3; i++) {
            addExercise(homes[i], "Barbell Squat Back");
            addExercise(homes[i], "Warm-up");
            addExercise(homes[i], "Barbell Back Squat");
        }

        com.fasterxml.jackson.databind.JsonNode after = wantedExercises();
        assertEquals(3, after.get("minimumHouseholds").asInt());
        assertEquals(before.get("hiddenNames").asInt() + 1, after.get("hiddenNames").asInt());
        assertEquals(List.of("Barbell Squat Back 3 OTHER_NAME Barbell Back Squat", "Warm-up 3 IGNORE null",
                "Zorpling Press 3 MISSING null"), wantedRows(after));
        assertFalse(after.toString().contains("Quill"), "a name two households added must never leave the server");
        // Nothing beside a name says who: exactly these fields.
        List<String> fields = new java.util.ArrayList<>();
        after.get("exercises").get(0).fieldNames().forEachRemaining(fields::add);
        assertEquals(List.of("name", "households", "fix", "libraryName"), fields);

        addExercise(homes[2], "Dr. Quill's knee thing");
        assertTrue(wantedRows(wantedExercises()).contains("Dr. Quill's knee thing 3 MISSING null"));
    }

    private com.fasterxml.jackson.databind.JsonNode wantedExercises() throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/admin/wanted-exercises")
                        .header("Authorization", "Bearer " + login(ADMIN_EMAIL, "password123")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private static List<String> wantedRows(com.fasterxml.jackson.databind.JsonNode report) {
        List<String> rows = new java.util.ArrayList<>();
        report.get("exercises").forEach(row -> rows.add(row.get("name").asText() + " " + row.get("households").asInt()
                + " " + row.get("fix").asText() + " " + row.get("libraryName").asText()));
        return rows;
    }

    private long household(String ownerEmail) throws Exception {
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, ownerEmail, "Home");
        return accountIdForOwner(ownerEmail);
    }

    private long addExercise(long accountId, String name) {
        jdbcTemplate.update("INSERT INTO exercises (account_id, name) VALUES (?, ?)", accountId, name);
        return jdbcTemplate.queryForObject("SELECT MAX(id) FROM exercises WHERE account_id = ?", Long.class, accountId);
    }

    private com.fasterxml.jackson.databind.JsonNode firstWorkouts() throws Exception {
        String adminToken = login(ADMIN_EMAIL, "password123");
        return objectMapper.readTree(mockMvc.perform(get("/api/admin/page-views")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("firstWorkouts");
    }

    private long householdSince(Instant signedUp) throws Exception {
        String email = uniqueEmail("firstworkout");
        RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Fresh");
        long accountId = accountIdForOwner(email);
        jdbcTemplate.update("UPDATE accounts SET created_at = ? WHERE id = ?", utc(signedUp), accountId);
        return accountId;
    }

    /** A workout saved at {@code savedAt}, for {@code forDate} (or then), with one set if an exercise is given. */
    private void workout(long accountId, Instant savedAt, Instant forDate, Long importBatchId, Long exerciseId) {
        java.time.LocalDateTime date = utc(forDate == null ? savedAt : forDate);
        long personId = jdbcTemplate.queryForObject("SELECT id FROM people WHERE account_id = ?", Long.class, accountId);
        jdbcTemplate.update("""
                INSERT INTO workout_sessions (person_id, started_at, last_activity_at, created_at, import_batch_id)
                VALUES (?, ?, ?, ?, ?)
                """, personId, date, date, utc(savedAt), importBatchId);
        if (exerciseId != null) {
            jdbcTemplate.update("""
                    INSERT INTO workout_sets (session_id, person_id, exercise_id, weight, reps, unit, created_at)
                    SELECT MAX(id), person_id, ?, 0, 8, 'lb', ? FROM workout_sessions WHERE person_id = ? GROUP BY person_id
                    """, exerciseId, date, personId);
        }
    }

    private static java.time.LocalDateTime utc(Instant instant) {
        return java.time.LocalDateTime.ofInstant(instant, java.time.ZoneOffset.UTC);
    }

    private com.fasterxml.jackson.databind.JsonNode earlyAccessRow(long accountId) throws Exception {
        for (var row : objectMapper.readTree(adminAccountsJson())) {
            if (row.get("id").asLong() == accountId) {
                return row.get("earlyAccess");
            }
        }
        throw new AssertionError("no household " + accountId);
    }
}
