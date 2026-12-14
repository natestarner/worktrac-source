package com.worktrac.backend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.billing.Subscription;
import com.worktrac.backend.billing.SubscriptionRepository;
import com.worktrac.backend.billing.SubscriptionStatus;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.HistoryDevice;
import com.worktrac.backend.support.MutableClock;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// POST /api/people/{id}/history/sync end to end: what a client holding some months gets back.
// The decisions under races are in HistorySyncServiceTest; that every write moves the right month's
// fingerprint is HistoryFingerprintTest. This is the protocol a real client sees, and the property
// that ties it to the old endpoint: a client that applies every reply ends up holding exactly what
// GET /history returns.
@AutoConfigureMockMvc
class HistorySyncTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, HistorySyncTest.class);
    }

    @TestConfiguration
    static class ClockTestConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock();
        }
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private MutableClock clock;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private SubscriptionRepository subscriptionRepository;

    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long accountId;
    private long personId;
    private long exerciseId;

    @BeforeEach
    void setUp() throws Exception {
        clock.advance(Duration.between(clock.instant(), Instant.parse("2026-06-15T12:00:00Z")));
        String email = "sync-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registration.get("token").asText();
        accountId = registration.get("account").get("id").asLong();
        personId = registration.get("person").get("id").asLong();
        setFullHistory(true);
        String exercises = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        exerciseId = objectMapper.readTree(exercises).get(0).get("id").asLong();
    }

    @Test
    void aFirstSyncSendsEveryMonthNewestFirstAndAddsUpToHistory() throws Exception {
        logSet(createPastSession("2026-03-10T10:00:00Z"), 100, 5);
        logSet(createPastSession("2026-03-20T10:00:00Z"), 105, 5);
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        logLiveSet(115, 5);

        JsonNode reply = sync(Map.of());

        assertEquals(List.of("2026-06", "2026-05", "2026-03"), months(reply));
        assertEquals(List.of("2026-06", "2026-05", "2026-03"), fieldNames(reply.get("changed")));
        assertEquals(history(), flatten(reply), "the months, concatenated, are exactly GET /history");
    }

    // ── Scoped syncs: after a write on this device, only the touched workout's months ────────────

    @Test
    void aScopedSyncSendsOnlyTheTouchedMonthAndLeavesEveryOtherMonthAlone() throws Exception {
        logSet(createPastSession("2026-03-10T10:00:00Z"), 100, 5);
        long may = createPastSession("2026-05-10T10:00:00Z");
        logSet(may, 110, 5);
        HistoryDevice device = new HistoryDevice(objectMapper);
        device.apply(sync(Map.of()));

        logSet(may, 115, 5);
        JsonNode reply = scopedSync(device.have(), List.of(may), List.of(device.startedAtOf(may)));

        assertEquals(List.of("2026-05"), strings(reply.get("scope")));
        assertEquals(List.of("2026-05"), months(reply));
        assertEquals(List.of("2026-05"), fieldNames(reply.get("changed")));
        device.apply(reply);
        assertEquals(history(), device.flatten(), "March kept as held, May replaced: exactly GET /history");
    }

    // The case a scope built only from what the device holds gets wrong. Another device moves the
    // workout from May to March; this device, still holding it in May, writes to it. Reloading May
    // alone would leave May correctly empty and the workout NOWHERE on this device. The server adds
    // the month the workout is in now, so both are reloaded.
    @Test
    void aWorkoutMovedElsewhereIsFoundInItsNewMonthAfterAScopedSync() throws Exception {
        logSet(createPastSession("2026-03-10T10:00:00Z"), 100, 5);
        long moved = createPastSession("2026-05-10T10:00:00Z");
        logSet(moved, 110, 5);
        HistoryDevice device = new HistoryDevice(objectMapper);
        device.apply(sync(Map.of()));
        String heldStart = device.startedAtOf(moved);

        mockMvc.perform(patch("/api/sessions/" + moved)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startedAt\":\"2026-03-20T10:00:00Z\"}"))
                .andExpect(status().isOk());
        logSet(moved, 115, 5);
        JsonNode reply = scopedSync(device.have(), List.of(moved), List.of(heldStart));

        assertEquals(List.of("2026-05", "2026-03"), strings(reply.get("scope")));
        device.apply(reply);
        assertTrue(device.startedAtOf(moved) != null && device.startedAtOf(moved).startsWith("2026-03"),
                "the workout is on the device, in its new month");
        assertEquals(history(), device.flatten(), "and the device holds exactly GET /history");
    }

    // Tenancy: `sessions` is client-supplied. An id that is not this person's contributes no month --
    // it cannot be used to pull, or even probe, someone else's History.
    @Test
    void aScopedSyncIgnoresAWorkoutThatIsNotThePersons() throws Exception {
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        long sibling = objectMapper.readTree(mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sam\"}"))
                .andReturn().getResponse().getContentAsString()).get("id").asLong();
        String siblingWorkout = mockMvc.perform(post("/api/people/" + sibling + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"startedAt\":\"2026-01-10T10:00:00Z\"}"))
                .andReturn().getResponse().getContentAsString();
        long siblingSession = objectMapper.readTree(siblingWorkout).get("id").asLong();
        JsonNode held = sync(Map.of());

        JsonNode reply = scopedSync(held(held), List.of(siblingSession), List.of());

        assertTrue(strings(reply.get("scope")).isEmpty(), "another person's workout scopes nothing");
        assertTrue(reply.get("changed").isEmpty());
    }

    // An app from before scoped syncs never sends a scope, so it keeps getting the ordinary reply --
    // and a new app talking to an old server gets no `scope` back and applies it as ordinary too.
    @Test
    void anUnscopedRequestGetsAnUnscopedReply() throws Exception {
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        JsonNode first = sync(Map.of());

        JsonNode reply = sync(held(first));

        assertTrue(reply.get("scope") == null || reply.get("scope").isNull());
    }

    @Test
    void sendingBackWhatItReceivedGetsNothing() throws Exception {
        logSet(createPastSession("2026-03-10T10:00:00Z"), 100, 5);
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        JsonNode first = sync(Map.of());

        JsonNode second = sync(held(first));

        assertEquals(months(first), months(second));
        assertTrue(second.get("changed").isEmpty(), "nothing changed, so nothing is sent");
    }

    @Test
    void afterASetOnlyThatMonthIsSentAndApplyingItMatchesHistory() throws Exception {
        long march = createPastSession("2026-03-10T10:00:00Z");
        logSet(march, 100, 5);
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        JsonNode first = sync(Map.of());

        logSet(march, 102.5, 5);
        JsonNode second = sync(held(first));

        assertEquals(List.of("2026-03"), fieldNames(second.get("changed")));
        assertEquals(history(), flatten(apply(first, second)));
    }

    // Moving a month's only workout elsewhere empties the month: it is simply not listed, and a client
    // applying the reply drops it.
    @Test
    void aMonthThatEmptiesIsNoLongerListed() throws Exception {
        long march = createPastSession("2026-03-10T10:00:00Z");
        logSet(march, 100, 5);
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        JsonNode first = sync(Map.of());

        mockMvc.perform(patch("/api/sessions/" + march)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("startedAt", "2026-05-12T10:00:00Z"))))
                .andExpect(status().isOk());
        JsonNode second = sync(held(first));

        assertEquals(List.of("2026-05"), months(second));
        assertEquals(history(), flatten(apply(first, second)));
    }

    // Changing only when a workout ended (the past-session frame's End field) is a History change
    // like any other: its month comes back, and only its month.
    @Test
    void changingWhenAWorkoutEndedResendsItsMonth() throws Exception {
        logSet(createPastSession("2026-03-10T10:00:00Z"), 100, 5);
        long may = createPastSession("2026-05-10T10:00:00Z");
        logSet(may, 110, 5);
        JsonNode first = sync(Map.of());

        mockMvc.perform(patch("/api/sessions/" + may)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("endedAt", "2026-05-10T11:05:00Z"))))
                .andExpect(status().isOk());
        JsonNode second = sync(held(first));

        assertEquals(List.of("2026-05"), fieldNames(second.get("changed")), "only May is re-sent");
        assertEquals(history(), flatten(apply(first, second)));
    }

    // A workout with no sets is not a History row, but its month exists -- sent empty, so creating
    // one and logging into it later both register as changes.
    @Test
    void aMonthWhoseOnlyWorkoutHasNoSetsIsListedEmpty() throws Exception {
        createPastSession("2026-04-10T10:00:00Z");

        JsonNode reply = sync(Map.of());

        assertEquals(List.of("2026-04"), months(reply));
        assertEquals(0, reply.get("changed").get("2026-04").get("sessions").size());
    }

    @Test
    void aFingerprintThatMatchesNothingIsAnsweredWithTheMonthAndUnknownMonthsAreDropped() throws Exception {
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);

        JsonNode reply = sync(Map.of("2026-05", "not-a-real-fingerprint", "1999-01", "whatever", "junk", "x"));

        assertEquals(List.of("2026-05"), months(reply));
        assertEquals(List.of("2026-05"), fieldNames(reply.get("changed")));
    }

    @Test
    void theFreeWindowHidesOlderMonthsAndAnUpgradeBringsThemBack() throws Exception {
        logSet(createPastSession("2026-01-10T10:00:00Z"), 100, 5);
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);

        setFullHistory(false);
        JsonNode free = sync(Map.of());
        assertEquals(List.of("2026-05"), months(free));

        setFullHistory(true);
        JsonNode plus = sync(held(free));
        assertEquals(List.of("2026-05", "2026-01"), months(plus));
        assertEquals(List.of("2026-01"), fieldNames(plus.get("changed")),
                "only the month the upgrade brings back is sent -- May, inside the window, is the same on either plan");
    }

    // The rolling check end to end: a month asked for in `audit` comes back in full even though the
    // device holds it with the current fingerprint, and it is exactly the month GET /history builds.
    @Test
    void anAuditedMonthComesBackInFullAndMatchesGetHistory() throws Exception {
        logSet(createPastSession("2026-01-10T10:00:00Z"), 100, 5);
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);
        JsonNode first = sync(Map.of());

        String response = mockMvc.perform(post("/api/people/" + personId + "/history/sync")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("have", held(first), "audit", List.of("2026-01")))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode reply = objectMapper.readTree(response);

        assertEquals(List.of(), fieldNames(reply.get("changed")), "nothing changed");
        assertEquals(List.of("2026-01"), fieldNames(reply.get("audited")));
        assertEquals(first.get("changed").get("2026-01"), reply.get("audited").get("2026-01"),
                "the re-read month is exactly what the device was sent");
    }

    @Test
    void anAuditAskingForTooManyOrMalformedMonthsIsRefused() throws Exception {
        for (Object audit : List.of(List.of("2026-01", "2026-02", "2026-03"), List.of("January"))) {
            mockMvc.perform(post("/api/people/" + personId + "/history/sync")
                            .header("Authorization", "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("have", Map.of("2026-01", "x"), "audit", audit))))
                    .andExpect(status().isBadRequest());
        }
    }

    @Test
    void anotherHouseholdCannotSyncThisPersonsHistory() throws Exception {
        String strangerEmail = "stranger-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String strangerToken = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, strangerEmail, "Stranger").get("token").asText();

        mockMvc.perform(post("/api/people/" + personId + "/history/sync")
                        .header("Authorization", "Bearer " + strangerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"have\":{}}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void aMissingHaveIsTreatedAsHoldingNothing() throws Exception {
        logSet(createPastSession("2026-05-10T10:00:00Z"), 110, 5);

        String response = mockMvc.perform(post("/api/people/" + personId + "/history/sync")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();

        assertEquals(List.of("2026-05"), fieldNames(objectMapper.readTree(response).get("changed")));
    }

    // The drift canary's endpoint: logs and answers 204 for a person the caller can see, refuses a
    // person it cannot (404, as every person-scoped read), and refuses anything that is not a month id
    // -- it is a line in the logs, so it must never carry content.
    @Test
    void aDriftReportIsAcceptedForYourOwnPersonAndRefusedForAnotherHousehold() throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/history/drift")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"months\":[\"2026-05\"]}"))
                .andExpect(status().isNoContent());

        String strangerEmail = "drift-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String strangerToken = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, strangerEmail, "Stranger").get("token").asText();
        mockMvc.perform(post("/api/people/" + personId + "/history/drift")
                        .header("Authorization", "Bearer " + strangerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"months\":[\"2026-05\"]}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void aDriftReportCarriesMonthIdsAndNothingElse() throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/history/drift")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"months\":[\"bench 225x5 felt heavy\"]}"))
                .andExpect(status().isBadRequest());
    }

    // ── Helpers ──────────────────────────────────────────────────────────────────────────────

    private JsonNode sync(Map<String, String> have) throws Exception {
        String response = mockMvc.perform(post("/api/people/" + personId + "/history/sync")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("have", have))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private JsonNode scopedSync(Map<String, String> have, List<Long> sessions, List<String> at) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("have", have);
        body.put("sessions", sessions);
        body.put("at", at);
        String response = mockMvc.perform(post("/api/people/" + personId + "/history/sync")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response);
    }

    private static List<String> strings(JsonNode array) {
        List<String> values = new ArrayList<>();
        if (array != null) array.forEach(value -> values.add(value.asText()));
        return values;
    }

    // What a client holds after a reply: the fingerprint of every month it was sent.
    private static Map<String, String> held(JsonNode reply) {
        Map<String, String> have = new LinkedHashMap<>();
        reply.get("changed").properties().forEach(e -> have.put(e.getKey(), e.getValue().get("fp").asText()));
        return have;
    }

    // What a client does with a reply: keep each listed month it already holds, take each one sent.
    private JsonNode apply(JsonNode previous, JsonNode reply) {
        var merged = objectMapper.createObjectNode();
        var changed = merged.putObject("changed");
        var months = merged.putArray("months");
        for (JsonNode month : reply.get("months")) {
            String m = month.asText();
            months.add(m);
            changed.set(m, reply.get("changed").has(m) ? reply.get("changed").get(m) : previous.get("changed").get(m));
        }
        return merged;
    }

    private static List<String> months(JsonNode reply) {
        List<String> months = new ArrayList<>();
        reply.get("months").forEach(m -> months.add(m.asText()));
        return months;
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.properties().forEach(e -> names.add(e.getKey()));
        return names;
    }

    private JsonNode flatten(JsonNode reply) {
        var all = objectMapper.createArrayNode();
        for (JsonNode month : reply.get("months")) {
            reply.get("changed").get(month.asText()).get("sessions").forEach(all::add);
        }
        return all;
    }

    private JsonNode history() throws Exception {
        return objectMapper.readTree(mockMvc.perform(get("/api/people/" + personId + "/history")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private void setFullHistory(boolean full) {
        Subscription subscription = subscriptionRepository.findByAccountId(accountId).orElseThrow();
        subscription.setStatus(full ? SubscriptionStatus.ACTIVE : SubscriptionStatus.FREE);
        subscription.setPlan(full ? BillingPlan.PLUS : BillingPlan.FREE);
        subscriptionRepository.save(subscription);
    }

    private long createPastSession(String startedAt) throws Exception {
        String response = mockMvc.perform(post("/api/people/" + personId + "/sessions")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("startedAt", startedAt))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private void logSet(long sessionId, double weight, int reps) throws Exception {
        mockMvc.perform(post("/api/sessions/" + sessionId + "/sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps))))
                .andExpect(status().isOk());
    }

    private void logLiveSet(double weight, int reps) throws Exception {
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps))))
                .andExpect(status().isOk());
    }
}
