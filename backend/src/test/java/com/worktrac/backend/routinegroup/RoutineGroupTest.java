package com.worktrac.backend.routinegroup;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.membership.MembershipInvite;
import com.worktrac.backend.membership.MembershipInviteRepository;
import com.worktrac.backend.push.PushSender;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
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

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Following a family routine on your own phone (phase 6).
 *
 * <p>A household of Nate (the owner), Sam (who has a login of his own) and Lily (who doesn't), on
 * Plus. Nate's phone runs the routine and publishes it; Sam's phone follows it.
 */
@AutoConfigureMockMvc
class RoutineGroupTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineGroupTest.class);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private MembershipInviteRepository inviteRepository;

    @MockitoBean private EmailService emailService;
    @MockitoBean private PushSender pushSender;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String nateToken;
    private String samToken;
    private long accountId;
    private long nate;
    private long sam;
    private long lily;
    private String samEmail;

    @BeforeEach
    void setUpHousehold() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String email = "follow-" + suffix + "@example.com";
        nateToken = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate")
                .get("token").asText();
        JsonNode me = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(nateToken))));
        nate = me.get("people").get(0).get("id").asLong();
        accountId = me.get("account").get("id").asLong();
        mockMvc.perform(post("/api/auth/test/billing-plan").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", email).param("plan", "PLUS"))
                .andExpect(status().isNoContent());
        sam = addPerson("Sam");
        lily = addPerson("Lily");
        samEmail = "sam-" + suffix + "@example.com";
        samToken = giveALogin(sam, samEmail);
        when(pushSender.isConfigured()).thenReturn(true);
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private long addPerson(String name) throws Exception {
        return json(mockMvc.perform(post("/api/people")
                        .header("Authorization", bearer(nateToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name))))
                .andExpect(status().isOk()))
                .get("id").asLong();
    }

    private String giveALogin(long personId, String email) throws Exception {
        mockMvc.perform(post("/api/account/logins/" + personId + "/invite")
                        .header("Authorization", bearer(nateToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email))))
                .andExpect(status().isOk());
        long inviteId = inviteRepository.findPendingFor(accountId, personId).map(MembershipInvite::getId).orElseThrow();
        String known = "known-test-token-" + inviteId;
        jdbc.update("UPDATE membership_invites SET token_hash = ? WHERE id = ?",
                new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder().encode(known), inviteId);
        return json(mockMvc.perform(post("/api/auth/accept-invite")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "inviteId", inviteId, "token", known, "password", "password123"))))
                .andExpect(status().isOk()))
                .get("token").asText();
    }

    private ResultActions publish(String token, String key, long personId, long version, String status,
                                  String state, List<Long> invite) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("personId", personId);
        body.put("routineId", 1);
        body.put("routineName", "Saturday Circuit");
        body.put("version", version);
        body.put("status", status);
        body.put("state", state);
        body.put("invite", invite);
        return mockMvc.perform(put("/api/routine-groups/" + key)
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private ResultActions checkIn(String token, String key, long personId, Integer seg, String state) throws Exception {
        return checkIn(token, key, personId, seg, state, null);
    }

    private ResultActions checkIn(String token, String key, long personId, Integer seg, String state, Boolean finished)
            throws Exception {
        return checkIn(token, key, personId, seg, state, finished, null);
    }

    private ResultActions checkIn(String token, String key, long personId, Integer seg, String state, Boolean finished,
                                  Long have) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("personId", personId);
        body.put("seg", seg);
        body.put("state", state);
        if (finished != null) {
            body.put("finished", finished);
        }
        if (have != null) {
            body.put("have", have);
        }
        return mockMvc.perform(post("/api/routine-groups/" + key + "/check-in")
                .header("Authorization", bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body)));
    }

    private static String key() {
        return "g" + UUID.randomUUID().toString().replace("-", "");
    }

    private void registerDevice(String token, String deviceToken) throws Exception {
        mockMvc.perform(put("/api/push-devices")
                        .header("Authorization", bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("token", deviceToken, "platform", "ios"))))
                .andExpect(status().isNoContent());
    }

    // ── the run is relayed ──────────────────────────────────────────────────────────────────

    @Test
    void aFollowingPhoneReadsTheStartersRunAndTheStarterSeesWhereItIs() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{\"seg\":3}", List.of()).andExpect(status().isOk());

        JsonNode followed = json(checkIn(samToken, key, sam, 3, "following").andExpect(status().isOk()));
        assertThat(followed.get("state").asText()).isEqualTo("{\"seg\":3}");
        assertThat(followed.get("starterName").asText()).isEqualTo("Nate");
        assertThat(followed.get("routineName").asText()).isEqualTo("Saturday Circuit");
        assertThat(followed.hasNonNull("serverNow")).isTrue();

        JsonNode starter = json(publish(nateToken, key, nate, 2, "playing", "{\"seg\":4}", List.of()));
        JsonNode member = starter.get("members").get(0);
        assertThat(member.get("personId").asLong()).isEqualTo(sam);
        assertThat(member.get("followState").asText()).isEqualTo("following");
        assertThat(member.get("seg").asInt()).isEqualTo(3);
    }

    // Duet, Dec 16: Max carried on alone and saved, and Nate's phone said "Left at step 3". A finish is
    // said beside 'left' (V151), so 'left' keeps meaning "not following" to every reader.
    @Test
    void aPhoneThatAlreadyHasTheNewestRunIsNotSentItAgain() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 7, "playing", "{\"seg\":3}", List.of()).andExpect(status().isOk());

        // Has version 7: the answer carries everything but the run itself.
        JsonNode same = json(checkIn(samToken, key, sam, 3, "following", null, 7L).andExpect(status().isOk()));
        assertThat(same.get("version").asLong()).isEqualTo(7);
        assertThat(same.get("state").isNull()).isTrue();
        assertThat(same.hasNonNull("serverNow")).isTrue();
        assertThat(same.get("starterName").asText()).isEqualTo("Nate");

        // The starter moved on: the phone holding 7 gets 8.
        publish(nateToken, key, nate, 8, "playing", "{\"seg\":4}", List.of()).andExpect(status().isOk());
        JsonNode moved = json(checkIn(samToken, key, sam, 3, "following", null, 7L).andExpect(status().isOk()));
        assertThat(moved.get("version").asLong()).isEqualTo(8);
        assertThat(moved.get("state").asText()).isEqualTo("{\"seg\":4}");

        // A phone that says nothing (an older build) always gets it.
        JsonNode older = json(checkIn(samToken, key, sam, 4, "following").andExpect(status().isOk()));
        assertThat(older.get("state").asText()).isEqualTo("{\"seg\":4}");
    }

    @Test
    void theHouseholdListSaysWhoHasALoginOfTheirOwn() throws Exception {
        // From Nate's login: Sam has one, Lily doesn't, and Nate's own is not "another" login.
        JsonNode people = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(nateToken))))
                .get("people");
        assertThat(ownLogin(people, nate)).isFalse();
        assertThat(ownLogin(people, sam)).isTrue();
        assertThat(ownLogin(people, lily)).isFalse();

        // From Sam's: the other way round.
        people = json(mockMvc.perform(get("/api/auth/me").header("Authorization", bearer(samToken)))).get("people");
        assertThat(ownLogin(people, nate)).isTrue();
        assertThat(ownLogin(people, sam)).isFalse();
    }

    private static boolean ownLogin(JsonNode people, long personId) {
        for (JsonNode person : people) {
            if (person.get("id").asLong() == personId) {
                return person.get("hasOwnLogin").asBoolean();
            }
        }
        throw new AssertionError("No person " + personId);
    }

    @Test
    void someoneWhoFinishesOnTheirOwnLeavesAsFinishedAndRejoiningClearsIt() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of()).andExpect(status().isOk());
        checkIn(samToken, key, sam, 2, "own").andExpect(status().isOk());
        checkIn(samToken, key, sam, 5, "left", true).andExpect(status().isOk());

        JsonNode member = json(publish(nateToken, key, nate, 2, "playing", "{}", List.of())).get("members").get(0);
        assertThat(member.get("followState").asText()).isEqualTo("left");
        assertThat(member.hasNonNull("leftAt")).isTrue();
        assertThat(member.hasNonNull("finishedAt")).isTrue();

        checkIn(samToken, key, sam, 5, "following").andExpect(status().isOk());
        member = json(publish(nateToken, key, nate, 3, "playing", "{}", List.of())).get("members").get(0);
        assertThat(member.hasNonNull("finishedAt")).isFalse();
        assertThat(member.hasNonNull("leftAt")).isFalse();
    }

    // An older build says nothing about finishing: that is a plain 'left', and 'finished' alone,
    // without leaving, records nothing.
    @Test
    void leavingWithoutSayingFinishedIsAPlainLeave() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of()).andExpect(status().isOk());
        checkIn(samToken, key, sam, 2, "following", true).andExpect(status().isOk());
        JsonNode member = json(publish(nateToken, key, nate, 2, "playing", "{}", List.of())).get("members").get(0);
        assertThat(member.hasNonNull("finishedAt")).isFalse();

        checkIn(samToken, key, sam, 3, "left").andExpect(status().isOk());
        member = json(publish(nateToken, key, nate, 3, "playing", "{}", List.of())).get("members").get(0);
        assertThat(member.get("followState").asText()).isEqualTo("left");
        assertThat(member.hasNonNull("finishedAt")).isFalse();
    }

    @Test
    void anOlderPublishNeverWindsTheGroupBack() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 5, "playing", "{\"v\":5}", List.of()).andExpect(status().isOk());
        JsonNode late = json(publish(nateToken, key, nate, 4, "playing", "{\"v\":4}", List.of()));
        assertThat(late.get("state").asText()).isEqualTo("{\"v\":5}");
        assertThat(late.get("version").asLong()).isEqualTo(5);
    }

    @Test
    void onlyTheStartersLoginPublishes() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of()).andExpect(status().isOk());
        publish(samToken, key, sam, 2, "playing", "{\"hijack\":true}", List.of()).andExpect(status().isForbidden());
    }

    @Test
    void youFollowOnlyAsSomeoneYouMayLogFor() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of()).andExpect(status().isOk());
        checkIn(samToken, key, nate, 0, "following").andExpect(status().isForbidden());
    }

    @Test
    void anotherHouseholdCannotSeeTheGroup() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of()).andExpect(status().isOk());
        String other = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache,
                "other-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com", "Other").get("token").asText();
        mockMvc.perform(get("/api/routine-groups/" + key).header("Authorization", bearer(other)))
                .andExpect(status().isNotFound());
    }

    private static JsonNode only(JsonNode live, String key) {
        for (JsonNode group : live) {
            if (group.get("groupKey").asText().equals(key)) return group;
        }
        throw new AssertionError("not live: " + key);
    }

    @Test
    void theReviewEndsTheGroupAndItLeavesTheJoinList() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of()).andExpect(status().isOk());

        JsonNode live = json(mockMvc.perform(get("/api/routine-groups/live").header("Authorization", bearer(samToken))));
        assertThat(live.findValuesAsText("groupKey")).contains(key);
        JsonNode mine = json(mockMvc.perform(get("/api/routine-groups/live").header("Authorization", bearer(nateToken))));
        for (JsonNode g : mine) {
            if (g.get("groupKey").asText().equals(key)) assertThat(g.get("startedByYou").asBoolean()).isTrue();
        }

        // Who left it is named, so it isn't offered to them again; who follows it isn't.
        assertThat(only(live, key).get("leftPersonIds")).isEmpty();
        checkIn(samToken, key, sam, 0, "following").andExpect(status().isOk());
        checkIn(samToken, key, sam, 1, "left").andExpect(status().isOk());
        live = json(mockMvc.perform(get("/api/routine-groups/live").header("Authorization", bearer(samToken))));
        assertThat(only(live, key).get("leftPersonIds").toString()).isEqualTo("[" + sam + "]");

        JsonNode ended = json(publish(nateToken, key, nate, 2, "review", "{}", List.of()));
        assertThat(ended.hasNonNull("endedAt")).isTrue();
        live = json(mockMvc.perform(get("/api/routine-groups/live").header("Authorization", bearer(samToken))));
        assertThat(live.findValuesAsText("groupKey")).doesNotContain(key);

        // A phone still following hears that it ended (and goes to its own review).
        JsonNode followed = json(checkIn(samToken, key, sam, 9, "following").andExpect(status().isOk()));
        assertThat(followed.get("status").asText()).isEqualTo("review");
    }

    @Test
    void anUnknownGroupIs404() throws Exception {
        checkIn(samToken, key(), sam, 0, "following").andExpect(status().isNotFound());
    }

    // ── invitations ─────────────────────────────────────────────────────────────────────────

    @Test
    void aLoginWithNoPhoneIsEmailedOnceAndSomeoneWithNoLoginIsNotInvited() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of(sam, lily)).andExpect(status().isOk());
        publish(nateToken, key, nate, 2, "playing", "{}", List.of(sam, lily)).andExpect(status().isOk());

        verify(emailService, timeout(5000)).sendRoutineInvite(eq(samEmail), eq("Nate"),
                eq("Saturday Circuit"), any());
        verify(emailService, after(1000).times(1)).sendRoutineInvite(eq(samEmail), any(), any(), any());
        verify(pushSender, never()).send(anyString(), any());

        Integer lilyRows = jdbc.queryForObject("SELECT COUNT(*) FROM routine_group_members m JOIN routine_groups g "
                + "ON g.id = m.group_id WHERE g.group_key = ? AND m.person_id = ?", Integer.class, key, lily);
        assertThat(lilyRows).isZero();
    }

    @Test
    void aLoginWithAPhoneIsPushedInsteadOfEmailed() throws Exception {
        registerDevice(samToken, "samphone01");
        when(pushSender.send(eq("samphone01"), any())).thenReturn(PushSender.Result.SENT);

        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of(sam)).andExpect(status().isOk());

        verify(pushSender, timeout(5000)).send(eq("samphone01"), any());
        verify(emailService, after(1000).never()).sendRoutineInvite(any(), any(), any(), any());
    }

    @Test
    void aDeadTokenIsForgottenAndTheInvitationGoesByEmail() throws Exception {
        registerDevice(samToken, "samphone02");
        when(pushSender.send(eq("samphone02"), any())).thenReturn(PushSender.Result.DEAD_TOKEN);

        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of(sam)).andExpect(status().isOk());

        verify(emailService, timeout(5000)).sendRoutineInvite(eq(samEmail), any(), any(), any());
        Integer left = jdbc.queryForObject("SELECT COUNT(*) FROM push_devices WHERE token = 'samphone02'", Integer.class);
        assertThat(left).isZero();
    }

    @Test
    void theStarterIsNeverInvitedToTheirOwnRun() throws Exception {
        String key = key();
        publish(nateToken, key, nate, 1, "playing", "{}", List.of(nate)).andExpect(status().isOk());
        verify(emailService, after(1000).never()).sendRoutineInvite(any(), any(), any(), any());
    }

    // ── devices ─────────────────────────────────────────────────────────────────────────────

    @Test
    void aDeviceBelongsToWhoeverSignedInOnItLast() throws Exception {
        registerDevice(samToken, "sharedipad01");
        registerDevice(nateToken, "sharedipad01");
        Integer samRows = jdbc.queryForObject("SELECT COUNT(*) FROM push_devices d JOIN account_memberships m "
                + "ON m.user_id = d.user_id WHERE d.token = 'sharedipad01' AND m.person_id = ?", Integer.class, sam);
        assertThat(samRows).isZero();

        // Signing out forgets it for that login only.
        mockMvc.perform(post("/api/push-devices/forget")
                        .header("Authorization", bearer(samToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("token", "sharedipad01"))))
                .andExpect(status().isNoContent());
        Integer rows = jdbc.queryForObject("SELECT COUNT(*) FROM push_devices WHERE token = 'sharedipad01'", Integer.class);
        assertThat(rows).isEqualTo(1);
    }
}
