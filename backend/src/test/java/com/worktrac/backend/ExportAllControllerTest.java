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

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// The "export all data" account-wide download: one CSV per person on the account, zipped
// together (see export/CsvExportService#exportAll and ExportController#exportAll), wired up
// from AppSettingsTab.jsx rather than the per-person History tab export CsvExportControllerTest
// already covers.
@AutoConfigureMockMvc
class ExportAllControllerTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ExportAllControllerTest.class);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TestCodeCache testCodeCache;

    @MockitoBean
    private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private long primaryPersonId;

    @BeforeEach
    void setUp() throws Exception {
        String email = "export-all-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registerJson = RegistrationTestSupport.registerAndConfirm(mockMvc, objectMapper, testCodeCache, email, "Nate");
        token = registerJson.get("token").asText();
        primaryPersonId = registerJson.get("person").get("id").asLong();
    }

    private long addPerson(String name) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("name", name));
        String response = mockMvc.perform(post("/api/people")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private long createExercise(String name) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of(
                "name", name));
        String response = mockMvc.perform(post("/api/exercises")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private void logLiveSet(long personId, long exerciseId, double weight, int reps) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("exerciseId", exerciseId, "weight", weight, "reps", reps));
        mockMvc.perform(post("/api/people/" + personId + "/live-sets")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk());
    }

    @Test
    void zipsOnePerPersonCsvForEveryPersonOnTheAccount() throws Exception {
        long exercise = createExercise("Bench Press");

        long secondPersonId = addPerson("Jax");

        logLiveSet(primaryPersonId, exercise, 135, 8);
        logLiveSet(secondPersonId, exercise, 45, 12);

        byte[] zipBytes = mockMvc.perform(get("/api/export/all.zip").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();

        Map<String, String> entries = unzip(zipBytes);
        assertEquals(2, entries.size(), "one CSV entry per person on the account");

        boolean sawNate = false;
        boolean sawJax = false;
        for (Map.Entry<String, String> entry : entries.entrySet()) {
            // Same UTF-8 BOM as the single-person download -- without it Excel mangles any
            // non-ASCII text (a curly apostrophe reads "â€™").
            assertTrue(entry.getValue().startsWith("﻿Date,"), entry.getKey() + " must open with a UTF-8 BOM");
            if (entry.getKey().startsWith("Nate-workout-data-")) {
                sawNate = true;
                assertTrue(entry.getValue().contains("Bench Press"), "Nate's CSV should contain his logged set");
                assertTrue(entry.getValue().contains("135.00"));
            } else if (entry.getKey().startsWith("Jax-workout-data-")) {
                sawJax = true;
                assertTrue(entry.getValue().contains("Bench Press"), "Jax's CSV should contain his logged set");
                assertTrue(entry.getValue().contains("45.00"));
            }
        }
        assertTrue(sawNate, "expected an entry for Nate");
        assertTrue(sawJax, "expected an entry for Jax");
    }

    @Test
    void disambiguatesZipEntriesWhenTwoPeopleShareADisplayName() throws Exception {
        long secondPersonId = addPerson("Temp");
        mockMvc.perform(patch("/api/people/" + secondPersonId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "Nate"))))
                .andExpect(status().isOk());

        byte[] zipBytes = mockMvc.perform(get("/api/export/all.zip").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();

        Map<String, String> entries = unzip(zipBytes);
        assertEquals(2, entries.size(), "both same-named people should get their own zip entry, not overwrite each other");
        long distinctPrefixed = entries.keySet().stream().filter(name -> name.contains("-" + secondPersonId + ".csv")).count();
        assertEquals(1, distinctPrefixed, "the colliding entry should be disambiguated with the person's id");
    }

    // A name is free text, and the zip carried it into entry names as typed: "QA A/B: Kid?" became
    // a folder "QA-A" holding "B:-Kid?-...", which Windows refuses to unzip, and "QA Twin" beside
    // "qa twin" overwrote each other on a case-insensitive file system (Duet, Dec 18, F17).
    @Test
    void entryNamesAreSafeOnWindowsAndUniqueIgnoringCase() throws Exception {
        addPerson("QA A/B: Kid?");
        addPerson("QA Twin");
        long lower = addPerson("qa twin");

        byte[] zipBytes = mockMvc.perform(get("/api/export/all.zip").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();

        Map<String, String> entries = unzip(zipBytes);
        assertEquals(4, entries.size(), "one entry per person, none overwritten");
        for (String name : entries.keySet()) {
            assertTrue(name.matches("[^\\\\/:*?\"<>|]+\\.csv"), name + " must be one Windows-safe file name");
        }
        assertTrue(entries.keySet().stream().anyMatch(name -> name.startsWith("QA-A-B-Kid-workout-data-")),
                entries.keySet().toString());
        long distinctIgnoringCase = entries.keySet().stream().map(String::toLowerCase).distinct().count();
        assertEquals(4, distinctIgnoringCase, "no two entries may differ only by case");
        assertTrue(entries.keySet().stream().anyMatch(name -> name.endsWith("-" + lower + ".csv")),
                "the case-only twin is told apart by its id");
    }

    private Map<String, String> unzip(byte[] zipBytes) throws Exception {
        Map<String, String> entries = new HashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                ByteArrayOutputStream content = new ByteArrayOutputStream();
                zip.transferTo(content);
                entries.put(entry.getName(), content.toString("UTF-8"));
            }
        }
        return entries;
    }
}
