package com.worktrac.backend;

import com.worktrac.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class CoreCrudControllerTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, CoreCrudControllerTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    // EmailService's real constructor builds a live Azure EmailClient from
    // app.email.connection-string, which is empty in the "local" test profile (no real ACS
    // resource in CI) -- @MockitoBean replaces the bean entirely so that constructor never runs.
    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;

    @BeforeEach
    void registerAccount() throws Exception {
        String email = "crud-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
    }

    // The App Store app reads its minimum supported build from /me (ClientConfigDto), and the auth
    // snapshot keeps it for an offline open. Unconfigured, every build is supported and there is no
    // store link, so no app shows "Update Huddle".
    @Test
    void meCarriesTheClientConfigWithEveryBuildSupportedByDefault() throws Exception {
        mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.client.minSupportedNativeBuild").value(0))
                .andExpect(jsonPath("$.client.appStoreUrl").value(""));
    }

    @Test
    void cannotDeletePrimaryPerson() throws Exception {
        String meResponse = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        long primaryPersonId = objectMapper.readTree(meResponse).get("people").get(0).get("id").asLong();

        mockMvc.perform(delete("/api/people/" + primaryPersonId).header("Authorization", "Bearer " + token))
                .andExpect(status().isConflict());
    }

    @Test
    void creatingAnExerciseTwiceWithSameIdempotencyKeyDedupesToOneRow() throws Exception {
        String key = UUID.randomUUID().toString();
        String body = objectMapper.writeValueAsString(Map.of("name", "Zorp Press", "idempotencyKey", key));

        String first = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long firstId = objectMapper.readTree(first).get("id").asLong();

        // Replaying the SAME create (dropped response / offline replay) must return the existing
        // exercise, not insert a second one.
        String second = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long secondId = objectMapper.readTree(second).get("id").asLong();

        assertEquals(firstId, secondId);

        // And the catalog contains exactly one exercise by that name.
        String list = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        long count = 0;
        for (JsonNode ex : objectMapper.readTree(list)) {
            if (ex.get("name").asText().equals("Zorp Press")) count++;
        }
        assertEquals(1, count);
    }

    @Test
    void canRenamePrimaryAndNonPrimaryPerson() throws Exception {
        String meResponse = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        long primaryPersonId = objectMapper.readTree(meResponse).get("people").get(0).get("id").asLong();

        mockMvc.perform(patch("/api/people/" + primaryPersonId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Nathaniel"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Nathaniel"));

        String samBody = objectMapper.writeValueAsString(Map.of("name", "Sam"));
        String samResponse = mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(samBody))
                .andReturn().getResponse().getContentAsString();
        long samId = objectMapper.readTree(samResponse).get("id").asLong();

        mockMvc.perform(patch("/api/people/" + samId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Samuel"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Samuel"));
    }

    @Test
    void renamingPersonRejectsBlankName() throws Exception {
        String meResponse = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        long primaryPersonId = objectMapper.readTree(meResponse).get("people").get(0).get("id").asLong();

        mockMvc.perform(patch("/api/people/" + primaryPersonId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "  "))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void canAddAndRemoveNonPrimaryPerson() throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("name", "Sam"));
        String response = mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long samId = objectMapper.readTree(response).get("id").asLong();

        mockMvc.perform(delete("/api/people/" + samId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());
    }

    @Test
    void removingNonPrimaryPersonCascadesTheirSessionsSetsRoutinesAndSetupFields() throws Exception {
        String personBody = objectMapper.writeValueAsString(Map.of("name", "Sam"));
        String personResponse = mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(personBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long samId = objectMapper.readTree(personResponse).get("id").asLong();

        String exBody = objectMapper.writeValueAsString(Map.of(
                "name", "Sam's Exercise With Setup"));
        String exResponse = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(exBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long exerciseId = objectMapper.readTree(exResponse).get("id").asLong();

        // Give Sam a routine, a logged set (which auto-creates a session), and a per-person
        // setup field before deleting them, so the delete actually exercises the FK cascade
        // chain (routines/routine_exercises, workout_sessions/workout_sets,
        // person_exercise/person_exercise_fields) rather than trivially succeeding on a
        // person with no data.
        String routineBody = objectMapper.writeValueAsString(Map.of("name", "Sam's Routine", "exercises", List.of(Map.of("exerciseId", exerciseId))));
        mockMvc.perform(post("/api/people/" + samId + "/routines")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(routineBody))
                .andExpect(status().isOk());

        String setBody = objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", 45, "reps", 10));
        mockMvc.perform(post("/api/people/" + samId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(setBody))
                .andExpect(status().isOk());

        String fieldBody = objectMapper.writeValueAsString(Map.of("name", "Pin height"));
        long fieldId = objectMapper.readTree(mockMvc.perform(
                        post("/api/people/" + samId + "/exercises/" + exerciseId + "/custom-fields")
                                .header("Authorization", "Bearer " + token)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(fieldBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();

        String valueBody = objectMapper.writeValueAsString(Map.of("value", "5"));
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/people/" + samId + "/exercises/" + exerciseId + "/custom-fields/" + fieldId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(valueBody))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/people/" + samId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        String peopleResponse = mockMvc.perform(get("/api/people").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode people = objectMapper.readTree(peopleResponse);
        for (JsonNode p : people) {
            assertFalse(p.get("id").asLong() == samId, "Sam should no longer be listed after removal");
        }

        // Sam's personId is gone -- every endpoint scoped to it must now 404, confirming
        // there's no orphaned data left reachable under the deleted personId.
        mockMvc.perform(get("/api/people/" + samId + "/routines").header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/people/" + samId + "/history").header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/people/" + samId + "/exercises/" + exerciseId + "/custom-fields")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void softDeletedExerciseDisappearsFromList() throws Exception {
        String exBody = objectMapper.writeValueAsString(Map.of(
                "name", "Soft Delete Me"));
        String exResponse = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(exBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long exerciseId = objectMapper.readTree(exResponse).get("id").asLong();

        mockMvc.perform(delete("/api/exercises/" + exerciseId).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        String afterDelete = mockMvc.perform(get("/api/exercises").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode exercises = objectMapper.readTree(afterDelete);
        boolean stillPresent = false;
        for (JsonNode e : exercises) {
            if (e.get("id").asLong() == exerciseId) {
                stillPresent = true;
            }
        }
        assertFalse(stillPresent, "soft-deleted exercise should not appear in the picker list");
    }

    @Test
    void canUpdateAccountDefaultUnit() throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("defaultUnit", "kg"));
        String response = mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/account/default-unit")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals("kg", objectMapper.readTree(response).get("defaultUnit").asText());
    }

    // /me is what the app writes its auth snapshot from, so the new name must be there too.
    @Test
    void theOwnerCanRenameTheHousehold() throws Exception {
        rename("  The Rivera family ").andExpect(status().isOk());
        String me = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals("The Rivera family", objectMapper.readTree(me).get("account").get("name").asText());

        rename("   ").andExpect(status().isBadRequest());
        rename("x".repeat(201)).andExpect(status().isBadRequest());
    }

    private org.springframework.test.web.servlet.ResultActions rename(String name) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .put("/api/account/name")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", name))));
    }

    // Off for a new account (V102's default), the owner turns it on, and /me -- what the auth
    // snapshot is written from -- says so afterwards.
    @Test
    void muscleMapStartsOffAndTheOwnerCanTurnItOn() throws Exception {
        String before = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals(false, objectMapper.readTree(before).get("account").get("muscleMapEnabled").asBoolean(true));

        String response = mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/account/muscle-map")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("enabled", true))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals(true, objectMapper.readTree(response).get("muscleMapEnabled").asBoolean());

        String after = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        assertEquals(true, objectMapper.readTree(after).get("account").get("muscleMapEnabled").asBoolean());

        // And back off, so this class's other tests see the default.
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/account/muscle-map")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("enabled", false))))
                .andExpect(status().isOk());
    }

    @Test
    void setupValueRoundTripsPerPerson() throws Exception {
        String meResponse = mockMvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        long personId = objectMapper.readTree(meResponse).get("people").get(0).get("id").asLong();

        String exBody = objectMapper.writeValueAsString(Map.of(
                "name", "Bench Setup Test"));
        String exResponse = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(exBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long exerciseId = objectMapper.readTree(exResponse).get("id").asLong();

        String fieldBody = objectMapper.writeValueAsString(Map.of("name", "Bar catch pin"));
        long fieldId = objectMapper.readTree(mockMvc.perform(
                        post("/api/people/" + personId + "/exercises/" + exerciseId + "/custom-fields")
                                .header("Authorization", "Bearer " + token)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(fieldBody))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();

        String valueBody = objectMapper.writeValueAsString(Map.of("value", "5"));
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .put("/api/people/" + personId + "/exercises/" + exerciseId + "/custom-fields/" + fieldId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(valueBody))
                .andExpect(status().isOk());

        String fieldsResponse = mockMvc.perform(
                        get("/api/people/" + personId + "/exercises/" + exerciseId + "/custom-fields")
                                .header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getContentAsString();
        JsonNode values = objectMapper.readTree(fieldsResponse);
        assertEquals(1, values.size());
        assertEquals("5", values.get(0).get("value").asText());
        assertTrue(values.get(0).get("name").asText().contains("Bar catch pin"));
    }
}
