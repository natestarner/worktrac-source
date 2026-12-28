package com.worktrac.backend.routine;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.worktrac.backend.support.QueryPlans;
import com.worktrac.backend.support.RegistrationTestSupport;
import com.worktrac.backend.user.TestCodeCache;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// The Routines list must cost the same number of statements however many routines a person has,
// and however many family routines their household shares. Every routine's steps and every step's
// exercise are read to build the list; loaded lazily that was one SELECT per routine and one per
// exercise (backend-core.md, "A list that reads a lazy collection ... loads it in the list's own
// queries"), on a list the app opens constantly. RoutineRepository#findListedFor fetches them in its
// one statement. Same shape as PersonExerciseQueryCostTest.
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RoutineListQueryCostTest extends AbstractIntegrationTest {

    private static final String TEST_KEY = "local-dev-only-e2e-test-key-do-not-use-elsewhere";
    private static final int FEW = 2;
    private static final int MANY = 7;

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, RoutineListQueryCostTest.class);
        // Off by default: without it every count below is 0 and the test passes against anything.
        registry.add("spring.jpa.properties.hibernate.generate_statistics", () -> "true");
        registry.add("spring.jpa.properties.hibernate.session_factory.statement_inspector", Statements.class::getName);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private TestCodeCache testCodeCache;
    @Autowired private EntityManagerFactory entityManagerFactory;
    @Autowired private JdbcTemplate jdbcTemplate;

    @MockitoBean private EmailService emailService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private String token;
    private String ownerEmail;
    private long natePersonId;
    private long fewPersonId;
    private long manyPersonId;
    private List<Long> exerciseIds;

    @BeforeAll
    void setUp() throws Exception {
        ownerEmail = "routine-cost-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        JsonNode registration = RegistrationTestSupport.registerAndConfirm(
                mockMvc, objectMapper, testCodeCache, ownerEmail, "Nate");
        token = registration.get("token").asText();
        natePersonId = registration.get("person").get("id").asLong();
        fewPersonId = addPerson("Sam");
        manyPersonId = addPerson("Lily");

        JsonNode catalog = json(mockMvc.perform(get("/api/exercises").header("Authorization", bearer())));
        exerciseIds = new ArrayList<>();
        for (int i = 0; i < 3 * MANY; i++) {
            exerciseIds.add(catalog.get(i).get("id").asLong());
        }
        // Each routine has three steps of exercises no other routine uses, so a per-routine or a
        // per-exercise load would both show as a difference.
        for (int i = 0; i < FEW; i++) {
            createRoutine(fewPersonId, "Few " + i, i, false);
        }
        for (int i = 0; i < MANY; i++) {
            createRoutine(manyPersonId, "Many " + i, i, false);
        }
    }

    @Test
    void theRoutinesListCostsTheSameForFewAndManyRoutines() throws Exception {
        assertEquals(MANY, json(mockMvc.perform(get(listUrl(manyPersonId)).header("Authorization", bearer()))).size());

        long few = statementsFor(listUrl(fewPersonId));
        long many = statementsFor(listUrl(manyPersonId));
        assertTrue(few > 0, "statistics are on, so a list prepares some statements");
        assertEquals(few, many, "Routines list: " + FEW + " routines prepared " + few
                + " statements, " + MANY + " prepared " + many);
    }

    @Test
    void familyRoutinesInTheListAddNoStatementPerRoutine() throws Exception {
        mockMvc.perform(post("/api/auth/test/early-access").header("X-E2E-Test-Key", TEST_KEY)
                        .param("email", ownerEmail).param("feature", "family_routines").param("enabled", "true"))
                .andExpect(status().isNoContent());
        // Sam's list with one of Nate's family routines in it, then with several.
        createRoutine(natePersonId, "Family 0", 0, true);
        long one = statementsFor(listUrl(fewPersonId));
        for (int i = 1; i < MANY; i++) {
            createRoutine(natePersonId, "Family " + i, i, true);
        }
        assertEquals(FEW + MANY, json(mockMvc.perform(get(listUrl(fewPersonId)).header("Authorization", bearer()))).size());
        long several = statementsFor(listUrl(fewPersonId));
        assertEquals(one, several, "Routines list: 1 family routine prepared " + one
                + " statements, " + MANY + " prepared " + several);
    }

    // The count above can't see this: a collection left to its own SUBSELECT is still one statement, but
    // it repeats the search for the person's routines inside it. Alternatives, circuits and tags each did.
    @Test
    void theSearchForThePersonsRoutinesRunsOnce() throws Exception {
        Statements.SEEN.clear();
        json(mockMvc.perform(get(listUrl(manyPersonId)).header("Authorization", bearer())));
        List<String> searches = Statements.SEEN.stream().filter(sql -> sql.contains("is_family=1")).toList();
        assertEquals(1, searches.size(), "statements that search for the person's routines: " + searches);
    }

    // The list must cost what the person has, not what every household has. Written as one WHERE with ORs the
    // search scanned these tables; small ones are always scanned, so other households fill them first. The app asks
    // for the routines inside the person's programs with the list, and for the programs, by the same rule.
    @Test
    void theSearchSeeksThePersonsOwnRows() throws Exception {
        seedOtherHouseholds();
        jdbcTemplate.execute("ALTER DATABASE SCOPED CONFIGURATION CLEAR PROCEDURE_CACHE");
        json(mockMvc.perform(get(listUrl(manyPersonId) + "?programs=true").header("Authorization", bearer())));
        assertSeeks("routines", 2, "routine_exercises");
        json(mockMvc.perform(get("/api/people/" + manyPersonId + "/programs").header("Authorization", bearer())));
        assertSeeks("programs", 1, "program_workouts");
    }

    private void assertSeeks(String table, int searches, String fetched) throws Exception {
        List<String> plans = jdbcTemplate.queryForList("""
                SELECT CAST(p.query_plan AS NVARCHAR(MAX)) FROM sys.dm_exec_cached_plans c
                CROSS APPLY sys.dm_exec_sql_text(c.plan_handle) t CROSS APPLY sys.dm_exec_query_plan(c.plan_handle) p
                WHERE p.dbid = DB_ID() AND t.text LIKE '%from ' + ? + ' %is[_]family=1%' AND t.text NOT LIKE '%dm[_]exec%'""",
                String.class, table);
        assertEquals(searches, plans.size(), "plans for the search of " + table);
        for (String plan : plans) {
            List<QueryPlans.Access> read = QueryPlans.accesses(plan);
            assertTrue(read.stream().anyMatch(a -> a.table().equals(fetched)), "the plan reads " + fetched + ": " + read);
            List<QueryPlans.Access> scans = read.stream()
                    .filter(a -> Set.of("routines", "routine_exercises", "programs", "program_workouts", "people").contains(a.table()))
                    .filter(a -> !a.physicalOp().endsWith("Seek")).toList();
            assertTrue(scans.isEmpty(), "the search reads every household's rows: " + scans);
        }
    }

    // 3,000 households with a person, two routines each (one inside a program) and three steps in each.
    private void seedOtherHouseholds() {
        jdbcTemplate.execute("""
                SET NOCOUNT ON;
                DECLARE @n TABLE (n INT);
                INSERT INTO @n SELECT TOP 3000 ROW_NUMBER() OVER (ORDER BY (SELECT 1)) FROM sys.all_columns a, sys.all_columns b;
                DECLARE @accounts TABLE (id BIGINT);
                INSERT INTO accounts (name) OUTPUT inserted.id INTO @accounts SELECT CONCAT('Other ', n) FROM @n;
                DECLARE @people TABLE (id BIGINT);
                INSERT INTO people (account_id, name) OUTPUT inserted.id INTO @people SELECT id, 'Other' FROM @accounts;
                DECLARE @routines TABLE (id BIGINT);
                INSERT INTO routines (person_id, name, sort_order) OUTPUT inserted.id INTO @routines
                SELECT p.id, 'Other', k.n FROM @people p CROSS JOIN (VALUES (0), (1)) k(n);
                INSERT INTO programs (person_id, name, created_at) SELECT id, 'Other', SYSUTCDATETIME() FROM @people;
                UPDATE r SET program_id = p.id FROM routines r JOIN programs p ON p.person_id = r.person_id
                WHERE r.id IN (SELECT id FROM @routines) AND r.sort_order = 1;
                INSERT INTO program_workouts (program_id, week, position, routine_id)
                SELECT program_id, 1, k.n, id FROM routines CROSS JOIN (VALUES (0), (1), (2)) k(n) WHERE program_id IS NOT NULL;
                INSERT INTO routine_exercises (routine_id, exercise_id, sort_order)
                SELECT r.id, e.id, e.n FROM @routines r CROSS JOIN
                    (SELECT TOP 3 id, ROW_NUMBER() OVER (ORDER BY id) - 1 AS n FROM exercises ORDER BY id) e;""");
        for (String table : List.of("people", "routines", "routine_exercises", "programs", "program_workouts")) {
            jdbcTemplate.execute("UPDATE STATISTICS " + table);
        }
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────

    private long addPerson(String name) throws Exception {
        return json(mockMvc.perform(post("/api/people").header("Authorization", bearer())
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(Map.of("name", name))))).get("id").asLong();
    }

    private void createRoutine(long personId, String name, int index, boolean family) throws Exception {
        List<Map<String, Object>> steps = new ArrayList<>();
        for (int k = 0; k < 3; k++) {
            // An alternative on each, which every routine's steps bring in one statement (V182).
            steps.add(Map.of("exerciseId", exerciseIds.get(3 * index + k), "circuit", k / 2,
                    "alternatives", List.of(Map.of("exerciseId", exerciseIds.get(3 * index + (k + 1) % 3)))));
        }
        mockMvc.perform(post("/api/people/" + personId + "/routines").header("Authorization", bearer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "exercises", steps, "family", family,
                                // Two circuits (V206): the routines' own read, and a step's circuit is one of those.
                                "circuits", List.of(circuit("First"), circuit("Second")),
                                // Its own tag and one they share: every routine's tags come in one statement too (V203).
                                "tags", List.of("HIIT", "Tag " + index)))))
                .andExpect(status().isOk());
    }

    private static Map<String, Object> circuit(String name) {
        return Map.of("name", name, "rounds", 3, "oneAtATime", false,
                "roundRestUntilReady", false, "restAfterUntilReady", false);
    }

    private static String listUrl(long personId) {
        return "/api/people/" + personId + "/routines";
    }

    private long statementsFor(String url) throws Exception {
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        MvcResult result = mockMvc.perform(get(url).header("Authorization", bearer())).andReturn();
        assertEquals(200, result.getResponse().getStatus(), url + " -> " + result.getResponse().getStatus());
        return statistics.getPrepareStatementCount();
    }

    private String bearer() {
        return "Bearer " + token;
    }

    private JsonNode json(org.springframework.test.web.servlet.ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    /** Every statement Hibernate sends, in order. */
    public static class Statements implements StatementInspector {
        static final List<String> SEEN = new CopyOnWriteArrayList<>();

        @Override
        public String inspect(String sql) {
            SEEN.add(sql);
            return sql;
        }
    }
}
