package com.worktrac.backend.admin;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.billing.StripeService;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// The test-data cleanup at lower's real scale (~170,000 test households on 2026-12-06), and its
// promise that it leaves nothing behind. TestDataCleanupIntegrationTest covers the endpoints and
// the email patterns; this class covers the sweep itself.
@AutoConfigureMockMvc
class TestDataCleanupSweepTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, TestDataCleanupSweepTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TestDataCleanupService cleanup;

    @MockitoBean
    private EmailService emailService;

    // Stripe is unconfigured in the test profile; mocked so the cancel-on-deletion path runs.
    @MockitoBean
    private StripeService stripeService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private static String testEmail() {
        return "huddle+e2e-" + System.currentTimeMillis() + "-" + UUID.randomUUID() + "@starner.co";
    }

    private JsonNode register(String email, String name) throws Exception {
        return RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, name);
    }

    private AdminTestDataPreviewDto deleteEverything() {
        // A call is bounded in time, so a large backlog can take more than one, exactly like the
        // portal's button. Bounded here too, so a sweep that never finishes fails instead of hanging.
        AdminTestDataPreviewDto last = null;
        for (int call = 0; call < 20; call++) {
            last = cleanup.deleteAll();
            if (last.complete()) {
                return last;
            }
        }
        throw new AssertionError("still not complete after 20 calls: " + last);
    }

    private long count(String sql, Object... args) {
        Long n = jdbc.queryForObject(sql, Long.class, args);
        return n == null ? 0 : n;
    }

    // ---------------------------------------------------------------------------------------------
    // No loose threads

    /**
     * Every table that can hold a row belonging to a household, a login or a person, and how the
     * cleanup deals with it. The test below reads the live schema and fails on anything not listed,
     * so a migration that adds such a table cannot ship without somebody deciding how test data in
     * it is removed (TestDataCleanupService) -- the question this list exists to force.
     */
    private static final Map<String, String> HANDLED = Map.ofEntries(
            // NO ACTION foreign keys: each is deleted, or cleared, by the cleanup itself.
            Map.entry("account_memberships.account_id", "deleted per household"),
            Map.entry("account_memberships.person_id", "deleted per household, before people"),
            Map.entry("account_memberships.user_id", "deleted per household; a login still in one is kept"),
            Map.entry("ai_connections.account_id", "deleted per household"),
            Map.entry("ai_connections.user_id", "deleted per household; a login still in one is kept"),
            Map.entry("contact_messages.account_id", "deleted per household, first"),
            Map.entry("contact_messages.person_id", "deleted per household, first"),
            Map.entry("contact_messages.user_id", "deleted per household; a login still in one is kept"),
            Map.entry("exercises.account_id", "deleted per household"),
            Map.entry("exercises.created_by_user_id", "deleted per household; a login with one elsewhere is kept"),
            Map.entry("import_batches.person_id", "ImportBatchCleanup, per household"),
            Map.entry("import_batches.created_by_user_id", "ImportBatchCleanup; a login with one elsewhere is kept"),
            Map.entry("membership_invites.account_id", "deleted per household"),
            Map.entry("membership_invites.person_id", "deleted per household"),
            Map.entry("membership_invites.invited_by_user_id", "cleared for a deleted login"),
            Map.entry("people.account_id", "deleted per household"),
            Map.entry("routines.created_by_user_id", "cleared for a deleted login"),
            Map.entry("subscriptions.account_id", "deleted per household"),
            Map.entry("tags.account_id", "deleted per household"),
            Map.entry("tags.created_by_user_id", "deleted per household; a login with one elsewhere is kept"),
            Map.entry("workout_sets.person_id", "goes with its workout, which cascades from people"),
            // Cascading or SET NULL foreign keys: the database does it.
            Map.entry("ai_connection_people.person_id", "cascade"),
            Map.entry("body_weights.person_id", "cascade"),
            Map.entry("body_weight_consents.person_id", "cascade"),
            Map.entry("body_weight_consents.confirmed_by_user_id", "set null"),
            Map.entry("check_ins.person_id", "cascade"),
            Map.entry("check_ins.author_user_id", "set null"),
            // The Huddle login behind Explore (V155, Duet loop 2): deleting it empties the setting.
            Map.entry("creators.login_user_id", "set null"),
            Map.entry("login_activity_days.user_id", "cascade"),
            Map.entry("person_exercise.person_id", "cascade"),
            Map.entry("push_devices.user_id", "cascade"),
            Map.entry("programs.person_id", "cascade"),
            Map.entry("programs.created_by_user_id", "emptied for each login, before it goes"),
            Map.entry("routine_groups.account_id", "cascade"),
            Map.entry("routine_run_plans.person_id", "cascade"),
            Map.entry("routine_runs.person_id", "cascade"),
            Map.entry("routines.person_id", "cascade"),
            Map.entry("routines.assigned_by_user_id", "set null"),
            Map.entry("user_identities.user_id", "cascade"),
            Map.entry("workout_sessions.person_id", "cascade"),
            // No foreign key at all.
            Map.entry("access_invalidations.account_id", "transient: AccessInvalidationLog prunes it within minutes"),
            Map.entry("access_invalidations.user_id", "transient: AccessInvalidationLog prunes it within minutes"),
            Map.entry("ai_usage_daily.account_id", "cascades from its ai_connections row"),
            Map.entry("billing_events.account_id", "deleted per household"),
            Map.entry("program_people.person_id", "cascades from its program (program_id)"),
            Map.entry("program_workout_targets.person_id", "cascades from its program (program_workout_id)"),
            Map.entry("routine_list_positions.person_id", "cascades from its routine (routine_id)"),
            // A family routine followed on several phones (V149): the group cascades from its
            // household, its members from the group. No FK to users, so a test login that started
            // or followed one in a household that is staying is never held back by it.
            Map.entry("routine_groups.starter_user_id", "goes with its household (account_id cascades)"),
            Map.entry("routine_group_members.person_id", "cascades from its group (group_id)"),
            Map.entry("routine_group_members.user_id", "cascades from its group (group_id)"),
            Map.entry("routine_step_choices.person_id", "cascades from its routine step (routine_exercise_id)"),
            Map.entry("routine_step_targets.person_id", "cascades from its routine step (routine_exercise_id)"),
            Map.entry("server_errors.user_id", "kept: UsageDataRetention prunes it at 30 days"),
            Map.entry("contact_messages.submitter_email", "deleted per household"),
            Map.entry("membership_invites.email", "deleted per household (an invite FROM a real household stays: theirs)"),
            Map.entry("password_reset_codes.email", "deleted by email"),
            Map.entry("pending_registrations.email", "deleted by email"),
            Map.entry("registration_events.email", "deleted by email"),
            Map.entry("test_codes.email", "deleted by email"),
            Map.entry("user_identities.email_at_link", "cascade, with its login"),
            // A login's email changes (V152): cascade with the login, and pruned at 30 days anyway.
            Map.entry("email_changes.user_id", "cascade"),
            Map.entry("email_changes.old_email", "cascade, with its login"),
            Map.entry("email_changes.new_email", "cascade, with its login"),
            Map.entry("users.email", "the test login itself: deleted once nothing else points at it"));

    @Test
    void everyTableThatCanHoldTestDataIsAccountedFor() {
        // Every foreign key to a household, a login or a person...
        Set<String> found = new TreeSet<>(jdbc.queryForList("""
                SELECT OBJECT_NAME(fk.parent_object_id) + '.' + COL_NAME(fc.parent_object_id, fc.parent_column_id)
                FROM sys.foreign_keys fk
                JOIN sys.foreign_key_columns fc ON fc.constraint_object_id = fk.object_id
                WHERE OBJECT_NAME(fk.referenced_object_id) IN ('accounts', 'users', 'people')
                """, String.class));
        // ...and every column that names one, or an email address, without a foreign key.
        found.addAll(jdbc.queryForList("""
                SELECT t.name + '.' + c.name
                FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
                WHERE (c.name LIKE '%account[_]id' OR c.name LIKE '%user[_]id' OR c.name LIKE '%person[_]id'
                       OR c.name LIKE '%email%')
                  AND t.name NOT IN ('flyway_schema_history')
                  AND NOT EXISTS (SELECT 1 FROM sys.foreign_key_columns fc
                                  WHERE fc.parent_object_id = c.object_id AND fc.parent_column_id = c.column_id)
                """, String.class));

        Set<String> unhandled = new TreeSet<>(found);
        unhandled.removeAll(HANDLED.keySet());
        assertEquals(Set.of(), unhandled,
                "a table can now hold a household's, login's or person's rows that the e2e test-data cleanup"
                        + " does not know about: decide in TestDataCleanupService how test data in it is removed,"
                        + " then list it in HANDLED with that reason");
        Set<String> stale = new TreeSet<>(HANDLED.keySet());
        stale.removeAll(found);
        assertEquals(Set.of(), stale, "HANDLED lists columns the schema no longer has");
    }

    @Test
    void aFullyUsedTestHouseholdLeavesNoRowBehindAnywhere() throws Exception {
        String ownerEmail = testEmail();
        JsonNode owner = register(ownerEmail, "Tess");
        String token = owner.get("token").asText();
        long accountId = owner.get("account").get("id").asLong();
        long personId = owner.get("person").get("id").asLong();
        long ownerUserId = owner.get("user").get("id").asLong();
        seedEverythingTheApiOffers(token, personId);

        // A second test login, a member of the same household with its own person: deleted with it.
        String memberEmail = testEmail();
        long memberUserId = insertLogin(memberEmail);
        long memberPersonId = insertPerson(accountId, "Max");
        jdbc.update("INSERT INTO account_memberships (account_id, user_id, person_id, account_role) VALUES (?, ?, ?, 'MEMBER')",
                accountId, memberUserId, memberPersonId);
        // A password reset asked for, which leaves a reset code and (local/lower) a test code.
        mockMvc.perform(post("/api/auth/forgot-password").contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", ownerEmail))))
                .andExpect(status().isOk());
        assertTrue(count("SELECT COUNT(*) FROM password_reset_codes WHERE email = ?", ownerEmail) > 0,
                "the reset code this test means to clean up was never written");

        AdminTestDataPreviewDto result = deleteEverything();
        assertTrue(result.complete());

        List<String> leftovers = new ArrayList<>();
        leftovers.addAll(rowsNaming("account_id", accountId));
        leftovers.addAll(rowsNaming("person_id", personId));
        leftovers.addAll(rowsNaming("person_id", memberPersonId));
        leftovers.addAll(rowsNaming("user_id", ownerUserId));
        leftovers.addAll(rowsNaming("user_id", memberUserId));
        leftovers.addAll(rowsNamingEmail(ownerEmail));
        leftovers.addAll(rowsNamingEmail(memberEmail));
        assertEquals(List.of(), leftovers, "rows still pointing at the deleted test household");
        assertEquals(0, count("SELECT COUNT(*) FROM accounts WHERE id = ?", accountId));
    }

    private void seedEverythingTheApiOffers(String token, long personId) throws Exception {
        long exerciseId = objectMapper.readTree(mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Zorp Sweep " + personId))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("id").asLong();
        mockMvc.perform(post("/api/people/" + personId + "/exercises/" + exerciseId + "/custom-fields")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Pin height"))))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/people/" + personId + "/exercises/" + exerciseId + "/tags")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("tags", List.of("Sweep tag")))))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", 135, "reps", 8))))
                .andExpect(status().isOk());
        long routineId = objectMapper.readTree(mockMvc.perform(post("/api/people/" + personId + "/routines")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Sweep routine",
                                "exercises", List.of(Map.of("exerciseId", exerciseId))))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("id").asLong();
        // A program holding that routine, and one living inside it: the two tables point at each other.
        jdbc.update("INSERT INTO programs (person_id, name, times_around, created_by_user_id, created_at)"
                + " SELECT ?, 'Sweep program', 1, created_by_user_id, SYSUTCDATETIME() FROM routines WHERE id = ?", personId, routineId);
        long programId = jdbc.queryForObject("SELECT id FROM programs WHERE person_id = ?", Long.class, personId);
        jdbc.update("INSERT INTO program_workouts (program_id, week, position, routine_id) VALUES (?, 1, 0, ?)", programId, routineId);
        jdbc.update("INSERT INTO program_workout_targets (program_workout_id, person_id, routine_step_id, position, target_reps)"
                + " SELECT w.id, ?, s.id, 1, 8 FROM program_workouts w JOIN routine_exercises s ON s.routine_id = w.routine_id"
                + " WHERE w.program_id = ?", personId, programId);
        jdbc.update("INSERT INTO program_people (program_id, person_id, started_at) VALUES (?, ?, SYSUTCDATETIME())", programId, personId);
        jdbc.update("UPDATE routines SET program_id = ? WHERE id = ?", programId, routineId);
        mockMvc.perform(put("/api/people/" + personId + "/body-weight-tracking")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("enabled", true, "adult", true))))
                .andExpect(status().isNoContent());
        mockMvc.perform(put("/api/people/" + personId + "/body-weights/2026-12-27")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("weight", 180, "unit", "lb"))))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/api/people/" + personId + "/check-ins")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bodyWeight", 180, "bodyWeightUnit", "lb"))))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/contact")
                        .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("category", "BUG", "subject", "Sweep",
                                "message", "A message the cleanup must not leave behind.", "personId", personId))))
                .andExpect(status().isAccepted());
    }

    // Every column whose name ends in the given id kind, anywhere in the schema, holding this id.
    private List<String> rowsNaming(String kind, long id) {
        List<String> hits = new ArrayList<>();
        for (Map<String, Object> column : jdbc.queryForList("""
                SELECT t.name AS tbl, c.name AS col FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
                WHERE c.name = ? OR c.name LIKE ?""", kind, "%[_]" + kind)) {
            String table = (String) column.get("tbl");
            String col = (String) column.get("col");
            if (table.equals("access_invalidations")) {
                continue; // transient by design, pruned within minutes (HANDLED)
            }
            long n = count("SELECT COUNT(*) FROM [" + table + "] WHERE [" + col + "] = ?", id);
            if (n > 0) {
                hits.add(table + "." + col + " = " + id + " (" + n + " rows)");
            }
        }
        return hits;
    }

    private List<String> rowsNamingEmail(String email) {
        List<String> hits = new ArrayList<>();
        for (Map<String, Object> column : jdbc.queryForList("""
                SELECT t.name AS tbl, c.name AS col FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
                JOIN sys.types ty ON ty.user_type_id = c.user_type_id
                WHERE c.name LIKE '%email%' AND ty.name IN ('nvarchar', 'varchar')""")) {
            String table = (String) column.get("tbl");
            String col = (String) column.get("col");
            long n = count("SELECT COUNT(*) FROM [" + table + "] WHERE [" + col + "] = ?", email);
            if (n > 0) {
                hits.add(table + "." + col + " = " + email + " (" + n + " rows)");
            }
        }
        return hits;
    }

    // ---------------------------------------------------------------------------------------------
    // What counts as test data

    @Test
    void aTestLoginInvitedIntoARealHouseholdNeverTakesThatHouseholdWithIt() throws Exception {
        JsonNode real = register("real-" + UUID.randomUUID() + "@example.com", "Rhea");
        long realAccountId = real.get("account").get("id").asLong();
        String testMemberEmail = testEmail();
        JsonNode testOwn = register(testMemberEmail, "Theo");
        long testUserId = testOwn.get("user").get("id").asLong();
        long testOwnAccountId = testOwn.get("account").get("id").asLong();
        long memberPersonId = insertPerson(realAccountId, "Theo");
        jdbc.update("INSERT INTO account_memberships (account_id, user_id, person_id, account_role) VALUES (?, ?, ?, 'MEMBER')",
                realAccountId, testUserId, memberPersonId);

        deleteEverything();

        assertEquals(0, count("SELECT COUNT(*) FROM accounts WHERE id = ?", testOwnAccountId),
                "the test login's own household is test data");
        assertEquals(1, count("SELECT COUNT(*) FROM accounts WHERE id = ?", realAccountId),
                "a real household is never deleted because a test login is a member of it");
        assertEquals(1, count("SELECT COUNT(*) FROM people WHERE id = ?", memberPersonId));
        assertEquals(1, count("SELECT COUNT(*) FROM account_memberships WHERE account_id = ? AND user_id = ?",
                realAccountId, testUserId), "and the membership, which is the real household's, stays");
        assertEquals(1, count("SELECT COUNT(*) FROM users WHERE id = ?", testUserId),
                "a test login still in a household that stays is kept");
    }

    // ---------------------------------------------------------------------------------------------
    // Scale and time

    @Test
    void moreTestHouseholdsThanOneStatementCanNameAreAllDeleted() {
        // SQL Server refuses a statement with more than 2,100 parameters, and the old cleanup bound
        // every test household's id in one statement. Lower had ~170,000.
        int households = 2_150;
        String batch = UUID.randomUUID().toString().substring(0, 8);
        insertTestHouseholds(households, batch);
        assertTrue(cleanup.preview().accountCount() >= households);

        AdminTestDataPreviewDto last = deleteEverything();

        assertTrue(last.complete());
        assertEquals(0, count("SELECT COUNT(*) FROM users WHERE email LIKE ?", "huddle+e2e-bulk-" + batch + "-%"));
        assertEquals(0, count("SELECT COUNT(*) FROM accounts WHERE name LIKE ?", "Bulk " + batch + " %"));
        assertEquals(0, cleanup.preview().accountCount());
    }

    @Test
    void aSweepThatRunsOutOfTimeSaysSoAndTheNextOneCarriesOn() {
        String batch = UUID.randomUUID().toString().substring(0, 8);
        insertTestHouseholds(3, batch);

        AdminTestDataPreviewDto outOfTime = cleanup.deleteOlderThan(Instant.now().plusSeconds(60), Duration.ZERO, false);
        assertNotNull(outOfTime);
        assertFalse(outOfTime.complete());
        assertEquals(0, outOfTime.accountCount());
        assertTrue(outOfTime.remainingAccountCount() >= 3);

        assertTrue(deleteEverything().complete());
        assertEquals(0, count("SELECT COUNT(*) FROM accounts WHERE name LIKE ?", "Bulk " + batch + " %"));
    }

    @Test
    void theRetentionSweepTakesOnlyTestDataOlderThanItsCutoff() throws Exception {
        JsonNode old = register(testEmail(), "Olde");
        long oldAccountId = old.get("account").get("id").asLong();
        long oldUserId = old.get("user").get("id").asLong();
        JsonNode recent = register(testEmail(), "Neve");
        long recentAccountId = recent.get("account").get("id").asLong();
        long recentUserId = recent.get("user").get("id").asLong();
        LocalDateTime threeWeeksAgo = LocalDateTime.now(ZoneOffset.UTC).minusDays(21);
        jdbc.update("UPDATE accounts SET created_at = ? WHERE id = ?", threeWeeksAgo, oldAccountId);
        jdbc.update("UPDATE users SET created_at = ? WHERE id = ?", threeWeeksAgo, oldUserId);

        AdminTestDataPreviewDto swept = cleanup.deleteOlderThan(
                Instant.now().minus(TestDataRetention.MIN_AGE), Duration.ofSeconds(30), false);

        assertNotNull(swept);
        assertEquals(0, count("SELECT COUNT(*) FROM accounts WHERE id = ?", oldAccountId));
        assertEquals(0, count("SELECT COUNT(*) FROM users WHERE id = ?", oldUserId));
        assertEquals(1, count("SELECT COUNT(*) FROM accounts WHERE id = ?", recentAccountId),
                "a test household younger than two weeks may belong to a test still running");
        assertEquals(1, count("SELECT COUNT(*) FROM users WHERE id = ?", recentUserId));
    }

    // ---------------------------------------------------------------------------------------------
    // Stopping the money

    @Test
    void aPayingStripeSubscriptionIsCancelledAndAFinishedOneIsLeftAlone() throws Exception {
        when(stripeService.isConfigured()).thenReturn(true);
        long paying = register(testEmail(), "Pay").get("account").get("id").asLong();
        long lapsed = register(testEmail(), "Lapse").get("account").get("id").asLong();
        String payingSub = "sub_sweep_" + UUID.randomUUID();
        String lapsedSub = "sub_sweep_" + UUID.randomUUID();
        jdbc.update("UPDATE subscriptions SET stripe_subscription_id = ?, status = 'ACTIVE', billing_plan = 'PLUS',"
                + " billing_source = 'STRIPE' WHERE account_id = ?", payingSub, paying);
        jdbc.update("UPDATE subscriptions SET stripe_subscription_id = ?, status = 'CANCELED', billing_plan = 'PLUS',"
                + " billing_source = 'STRIPE', current_period_end = ? WHERE account_id = ?",
                lapsedSub, LocalDateTime.now(ZoneOffset.UTC).minusDays(30), lapsed);

        deleteEverything();

        verify(stripeService, timeout(10_000)).cancelSubscription(payingSub);
        verify(stripeService, never()).cancelSubscription(lapsedSub);
    }

    // ---------------------------------------------------------------------------------------------
    // Fixtures written straight to the database: thousands of households through the API would take
    // minutes, and the cleanup reads only the rows, not how they were made.

    private long insertLogin(String email) {
        return jdbc.queryForObject("INSERT INTO users (email) OUTPUT INSERTED.id VALUES (?)", Long.class, email);
    }

    private long insertPerson(long accountId, String name) {
        return jdbc.queryForObject("INSERT INTO people (account_id, name, is_primary) OUTPUT INSERTED.id VALUES (?, ?, 0)",
                Long.class, accountId, name);
    }

    private void insertTestHouseholds(int n, String batch) {
        String numbers = "WITH n AS (SELECT TOP(" + n + ") ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS i"
                + " FROM sys.all_objects a CROSS JOIN sys.all_objects b) ";
        jdbc.update(numbers + "INSERT INTO accounts (name) SELECT CONCAT('Bulk ', ?, ' ', i) FROM n", batch);
        jdbc.update(numbers + "INSERT INTO users (email) SELECT CONCAT('huddle+e2e-bulk-', ?, '-', i, '@starner.co') FROM n",
                batch);
        jdbc.update("INSERT INTO people (account_id, name, is_primary) SELECT a.id, 'Bulk', 1 FROM accounts a"
                + " WHERE a.name LIKE ?", "Bulk " + batch + " %");
        jdbc.update("""
                INSERT INTO account_memberships (account_id, user_id, person_id, account_role)
                SELECT a.id, u.id, p.id, 'OWNER'
                FROM accounts a
                JOIN people p ON p.account_id = a.id
                JOIN users u ON u.email = CONCAT('huddle+e2e-bulk-', ?, '-', REPLACE(a.name, CONCAT('Bulk ', ?, ' '), ''),
                                                 '@starner.co')
                WHERE a.name LIKE ?""", batch, batch, "Bulk " + batch + " %");
        assertEquals(n, count("SELECT COUNT(*) FROM account_memberships m JOIN accounts a ON a.id = m.account_id"
                + " WHERE a.name LIKE ?", "Bulk " + batch + " %"), "fixture: every household got its owner");
    }
}
