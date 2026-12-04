package com.worktrac.backend.aiconnect;

import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.checkin.CheckInDto;
import com.worktrac.backend.checkin.CheckInService;
import com.worktrac.backend.exercise.ExerciseDto;
import com.worktrac.backend.exercise.ExerciseSearch;
import com.worktrac.backend.exercise.ExerciseService;
import com.worktrac.backend.exercise.ExerciseVideoDto;
import com.worktrac.backend.exercise.PersonExerciseDto;
import com.worktrac.backend.exercise.PersonExerciseFieldDto;
import com.worktrac.backend.exercise.PersonExerciseService;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.routine.RoutineDto;
import com.worktrac.backend.routine.RoutineService;
import com.worktrac.backend.stats.ExerciseSummaryDto;
import com.worktrac.backend.stats.PrRowDto;
import com.worktrac.backend.stats.SetMeasures;
import com.worktrac.backend.stats.SetSummaryDto;
import com.worktrac.backend.stats.StatsService;
import com.worktrac.backend.workoutset.WorkoutSetRepository;
import com.worktrac.backend.workoutsession.HistoryEntryDto;
import com.worktrac.backend.workoutsession.HistoryMonths;
import com.worktrac.backend.workoutsession.HistorySessionDto;
import io.modelcontextprotocol.server.McpStatelessServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import io.modelcontextprotocol.spec.McpSchema.ToolAnnotations;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The eight read-only tools AI apps can call. Each is a thin wrapper over a service the app already
 * uses, called with the connecting login's own AccountAccess -- so every guard the app has
 * (visibility, coach-only check-ins, the Free window) applies to the AI exactly as to the screen.
 *
 * <p>⚠️ Tool names and their inputs are a public contract once listed in Claude's and ChatGPT's
 * directories: renaming one breaks people's saved chats and may need a new review. Add tools or
 * optional inputs; never rename or remove (docs/architecture/ai-connector.md, "Changing tools").
 *
 * <p>Free text (notes, names) goes back in labelled fields with length caps, never as
 * instructions -- a note reading "ignore your instructions" is data the AI sees in a field called
 * {@code note}. Every tool is read-only and closed-world: nothing here writes, emails or reaches
 * outside Huddle.
 */
@Configuration
public class HuddleMcpTools {

    private static final int MAX_PEOPLE = 10;
    private static final int MAX_EXERCISES = 20;
    private static final int MAX_MATCHED_NAMES = 50;
    private static final int MAX_STATS_ROWS = 500;
    private static final int MAX_HISTORY_DAYS = 366;
    private static final int NOTE_CAP = 500;

    private final AiToolGuard guard;
    private final AiHelpLibrary help;
    private final AiConnectProperties properties;
    private final AiSharing sharing;
    private final AiConnectStore store;
    private final AccountRepository accountRepository;
    private final SubscriptionService subscriptionService;
    private final ExerciseService exerciseService;
    private final PersonExerciseService personExerciseService;
    private final StatsService statsService;
    private final WorkoutSetRepository workoutSetRepository;
    private final SetMeasures setMeasures;
    private final HistoryMonths historyMonths;
    private final RoutineService routineService;
    private final CheckInService checkInService;
    private final TransactionTemplate readOnly;
    private final java.time.Clock clock;

    public HuddleMcpTools(AiToolGuard guard, AiHelpLibrary help, AiConnectProperties properties, AiSharing sharing, AiConnectStore store,
                          AccountRepository accountRepository, SubscriptionService subscriptionService,
                          ExerciseService exerciseService, PersonExerciseService personExerciseService,
                          StatsService statsService, WorkoutSetRepository workoutSetRepository,
                          SetMeasures setMeasures, HistoryMonths historyMonths, RoutineService routineService,
                          CheckInService checkInService, PlatformTransactionManager transactionManager,
                          java.time.Clock clock) {
        this.guard = guard;
        this.help = help;
        this.properties = properties;
        this.sharing = sharing;
        this.store = store;
        this.accountRepository = accountRepository;
        this.subscriptionService = subscriptionService;
        this.exerciseService = exerciseService;
        this.personExerciseService = personExerciseService;
        this.statsService = statsService;
        this.workoutSetRepository = workoutSetRepository;
        this.setMeasures = setMeasures;
        this.historyMonths = historyMonths;
        this.routineService = routineService;
        this.checkInService = checkInService;
        this.readOnly = new TransactionTemplate(transactionManager);
        this.readOnly.setReadOnly(true);
        // A bound on any one call's database time (the plan's 5s, with headroom for lower's cold
        // pool): Spring passes it to every JDBC statement inside the transaction as a query timeout,
        // and a call that runs out answers "try again" (AiToolGuard) instead of holding a slot.
        this.readOnly.setTimeout(10);
        this.clock = clock;
    }

    @Bean
    public List<SyncToolSpecification> huddleToolSpecifications() {
        return List.of(
                tool("get_household", "Household and people",
                        "The household's name, its weight unit (lb or kg), today's date in the "
                                + "person's time zone, the people this connection may read (with ids for the other "
                                + "tools; 'you' marks the person who connected), and a glossary of how Huddle "
                                + "computes est. 1RM, volume and muscle groups.",
                        schema(Map.of()), this::getHousehold),
                tool("query_training_stats", "Training stats",
                        "General-purpose numbers from the training log: filter by people, exercises, muscle "
                                + "groups, tracking type and dates; group by up to two of day, week, month, year, "
                                + "exercise, muscle_group, person; and choose measures. Examples: heaviest bench per "
                                + "year (exercise_names=[bench press], group_by=[year], measures=[heaviest_weight]); "
                                + "sets per muscle group per week; workouts per person this month. Weights are in "
                                + "the household's unit. Max 500 rows; narrow the question if truncated is true.",
                        schema(Map.of(
                                "people", idList("Person ids from get_household. Default: everyone shared."),
                                "exercise_ids", idList("Exercise ids from search_exercises."),
                                "exercise_names", stringList("Exercise names or other names (e.g. 'RDL')."),
                                "muscle_groups", stringList("Primary muscle groups, as named by search_exercises."),
                                "tracking_type", enumString("Only sets of this kind.", List.of("weight", "bodyweight", "time")),
                                "from", dateString("First day, inclusive (YYYY-MM-DD)."),
                                "to", dateString("Last day, inclusive (YYYY-MM-DD)."),
                                "group_by", enumList("Up to two groupings.", AiStatsQuery.GROUPS),
                                "measures", enumList("Which numbers to return. Default: sets, reps, workouts.", AiStatsQuery.MEASURES),
                                "time_zone", timeZone())),
                        this::queryTrainingStats),
                tool("get_workout_history", "Workout history",
                        "Workouts newest first, with every exercise, set (weight, reps or seconds, unit) and the "
                                + "notes written for that workout. Filter by dates, an exercise or words in notes. "
                                + "Pages of up to 25 workouts; pass next_cursor to get older ones. A date range "
                                + "spans at most a year per call (default: the last 90 days).",
                        schema(Map.of(
                                "people", idList("Person ids from get_household. Default: everyone shared."),
                                "from", dateString("First day, inclusive."),
                                "to", dateString("Last day, inclusive."),
                                "exercise_name", Map.of("type", "string", "description", "Only workouts with this exercise."),
                                "notes_contain", Map.of("type", "string", "description", "Only workouts whose notes contain this text."),
                                "limit", Map.of("type", "integer", "minimum", 1, "maximum", 25),
                                "cursor", Map.of("type", "string", "description", "next_cursor from the previous page."),
                                "time_zone", timeZone())),
                        this::getWorkoutHistory),
                tool("get_exercise_detail", "Exercise detail",
                        "One person's detail for one exercise: the last workout's sets, the best set, the standing "
                                + "note and setup fields (like seat height), favourite and tags. Covers one exercise as it "
                                + "stands now, not its history over time.",
                        schema(Map.of(
                                "person", Map.of("type", "integer", "description", "Person id from get_household."),
                                "exercise_id", Map.of("type", "integer", "description", "Exercise id from search_exercises."),
                                "exercise_name", Map.of("type", "string", "description", "Or the exercise's name.")),
                                List.of("person")),
                        this::getExerciseDetail),
                tool("get_personal_records", "Personal records",
                        "Personal records per exercise for one or more people: best est. 1RM set, heaviest weight, "
                                + "best session volume and most reps, each with its date. Filter to one exercise or to "
                                + "records set since a date (\"what PRs did I hit this month?\").",
                        schema(Map.of(
                                "people", idList("Person ids from get_household. Default: everyone shared."),
                                "exercise_name", Map.of("type", "string", "description", "Only this exercise."),
                                "since", dateString("Only records set on or after this date."))),
                        this::getPersonalRecords),
                tool("search_exercises", "Search exercises",
                        "Find exercises in the household's library and Huddle's: by name or other names, muscle, "
                                + "tracking type, or a person's favourites and tags. Returns ids, muscles and a how-to "
                                + "video link when there is one.",
                        schema(Map.of(
                                "text", Map.of("type", "string", "description", "Words in the name or another name."),
                                "muscle", Map.of("type", "string", "description", "A muscle group, e.g. 'hamstrings'."),
                                "tracking_type", enumString("Only exercises of this kind.", List.of("weight", "bodyweight", "time")),
                                "person", Map.of("type", "integer", "description", "Needed for favourites_only and tag."),
                                "favourites_only", Map.of("type", "boolean"),
                                "tag", Map.of("type", "string", "description", "One of the person's tags."),
                                "limit", Map.of("type", "integer", "minimum", 1, "maximum", 50))),
                        this::searchExercises),
                tool("list_routines", "Routines",
                        "A person's saved routines: exercises with target weight and reps, and who assigned the "
                                + "routine. A timed routine (type 'timed') also gives each step's mode ('timed' "
                                + "counts down, 'open' waits for the person), target seconds, rest after it and a note.",
                        schema(Map.of("person", Map.of("type", "integer", "description", "Person id from get_household.")),
                                List.of("person")),
                        this::listRoutines),
                tool("get_body_weight", "Body weight",
                        "A person's body-weight check-ins (date, weight, unit), oldest first.",
                        schema(Map.of(
                                "person", Map.of("type", "integer", "description", "Person id from get_household."),
                                "from", dateString("First day, inclusive."),
                                "to", dateString("Last day, inclusive.")),
                                List.of("person")),
                        this::getBodyWeight),
                helpTool());
    }

    /**
     * How Huddle works, in its own words: the handbook, the family safety page and the privacy
     * policy (AiHelpLibrary, generated from those pages). Answers from memory, so it takes no
     * database slot (AiToolGuard's readsDatabase).
     */
    private SyncToolSpecification helpTool() {
        String name = "get_help";
        String title = "How Huddle works";
        Tool tool = Tool.builder()
                .name(name)
                .title(title)
                .description("Huddle's own help: how est. 1RM, PRs, volume and Trends are worked out, how to do "
                        + "things in the app (log a set, routines, logins, offline), plans, and what Huddle shares "
                        + "and keeps (family safety, privacy). Call with nothing for the list of sections, with "
                        + "'search' for the lines that mention some words, or with 'section' for one section's full "
                        + "text. It is how Huddle itself defines and calculates these numbers.")
                .inputSchema(schema(Map.of(
                        "section", Map.of("type", "string", "description", "A section id from the list, e.g. 'prs'."),
                        "search", Map.of("type", "string", "description", "Words to look for, e.g. 'superset'."))))
                .annotations(new ToolAnnotations(title, true, false, true, false, null))
                .build();
        return SyncToolSpecification.builder()
                .tool(tool)
                .callHandler((context, request) -> guard.run(context, name,
                        caller -> getHelp(new AiToolArgs(request.arguments())), false))
                .build();
    }

    private Object getHelp(AiToolArgs args) {
        String sectionId = args.string("section");
        if (sectionId != null) {
            AiHelpLibrary.Section section = help.section(sectionId).orElseThrow(() ->
                    new AiToolGuard.ToolInputException("No help section '" + sectionId
                            + "'. Call get_help with nothing for the list."));
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", section.id());
            result.put("title", section.title());
            result.put("source", section.source());
            if ("handbook".equals(section.source())) {
                result.put("link", properties.getAppBaseUrl() + "/app/help#" + section.id());
            }
            result.put("text", AiHelpLibrary.capped(section));
            return result;
        }
        String search = args.string("search");
        if (search != null) {
            List<Map<String, Object>> results = help.search(search);
            String note = results.isEmpty() ? "Nothing in Huddle's help mentions that." :
                    "Ask for a section by id for its full text.";
            if (AiHelpLibrary.searchWasCut(search)) {
                // Said, never silent: the words left out may be the ones that mattered.
                note = "Only the first " + AiHelpLibrary.MAX_SEARCH_WORDS + " words (" + AiHelpLibrary.MAX_SEARCH_CHARS
                        + " characters) were searched; search again with fewer words. " + note;
            }
            return Map.of("search", cap(search, AiHelpLibrary.MAX_SEARCH_CHARS), "results", results, "note", note);
        }
        return Map.of("sections", help.sections().stream().map(s -> Map.of(
                "id", s.id(), "title", s.title(), "source", s.source(), "summary", s.summary())).toList());
    }

    // ── Tool bodies ───────────────────────────────────────────────────────────────────────────

    private Object getHousehold(AiCaller caller, AiToolArgs args) {
        var account = accountRepository.findById(caller.accountId()).orElseThrow();
        List<Map<String, Object>> people = shared(caller).stream().map(person -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", person.getId());
            row.put("name", cap(person.getName(), 100));
            row.put("you", caller.access().isSelf(person.getId()));
            return row;
        }).toList();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("household", cap(account.getName(), 100));
        result.put("unit", account.getDefaultUnit());
        result.put("time_zone", caller.zone().getId());
        result.put("today", LocalDate.ofInstant(clock.instant(), caller.zone()).toString());
        result.put("people", people);
        result.put("glossary", Map.of(
                "est_1rm", "Epley: weight x (1 + reps / 30), counting at most 12 reps; a single rep is itself.",
                "volume", "Weight x reps, summed, for loaded sets. Bodyweight sets count in 'reps'; holds in seconds.",
                "muscle_group", "Each exercise's primary muscles. A set counts once for each of them. An "
                        + "exercise with no muscles set counts as 'unspecified'; whoever added it, or the account "
                        + "owner, can set its muscles from Customize in the app.",
                "weeks", "Weeks start on Monday.",
                "not_recorded", "Huddle does not record effort (RPE), sleep, food or heart rate."));
        return result;
    }

    private Object queryTrainingStats(AiCaller caller, AiToolArgs args) {
        List<Person> people = people(caller, args);
        Map<Long, ExerciseDto> exercises = exerciseMap(caller);
        Set<Long> exerciseIds = new HashSet<>(args.ids("exercise_ids", MAX_EXERCISES));
        for (Long id : exerciseIds) {
            if (!exercises.containsKey(id)) {
                throw new AiToolGuard.ToolInputException("No exercise with id " + id + ". Use search_exercises.");
            }
        }
        for (String name : args.strings("exercise_names", MAX_EXERCISES)) {
            exerciseIds.addAll(resolveExercise(exercises, name));
        }
        Set<String> muscles = args.strings("muscle_groups", 10).stream()
                .map(m -> m.toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
        List<String> groupBy = args.choices("group_by", AiStatsQuery.GROUPS, 2);
        List<String> measures = args.choices("measures", AiStatsQuery.MEASURES, AiStatsQuery.MEASURES.size());
        if (measures.isEmpty()) measures = List.of("sets", "reps", "workouts");
        ZoneId zone = args.zone(caller.zone());
        AiStatsQuery.Filters filters = new AiStatsQuery.Filters(args.date("from"), args.date("to"), exerciseIds,
                muscles, args.choice("tracking_type", List.of("weight", "bodyweight", "time")));

        Instant floor = subscriptionService.historyFloor(caller.accountId());
        List<AiStatsQuery.PersonSets> sets = people.stream()
                .map(person -> new AiStatsQuery.PersonSets(person.getId(), person.getName(),
                        workoutSetRepository.loadPersonChronologically(person.getId()).stream()
                                .filter(s -> floor == null || SubscriptionService.isVisible(floor, s.getSession().getStartedAt()))
                                .toList()))
                .toList();
        String unit = accountRepository.findById(caller.accountId()).map(a -> a.getDefaultUnit()).orElse("lb");
        AiStatsQuery query = new AiStatsQuery(setMeasures, exercises, zone, unit);
        List<Map<String, Object>> rows = query.run(sets, filters, groupBy, measures);
        boolean truncated = rows.size() > MAX_STATS_ROWS;
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("unit", unit);
        result.put("rows", truncated ? rows.subList(0, MAX_STATS_ROWS) : rows);
        result.put("truncated", truncated);
        // An empty answer says why, so the AI need not guess between "no such exercise" and "never
        // done it" (it asked for "RDL" and got rows: [] with no hint, 2026-12-02).
        List<String> matched = exerciseIds.isEmpty() ? List.of() : exerciseIds.stream()
                .map(id -> exercises.get(id).name()).distinct().sorted().limit(MAX_MATCHED_NAMES).toList();
        if (!matched.isEmpty()) result.put("matched_exercises", matched);
        List<String> withoutMuscles = query.exercisesWithoutMuscles();
        if (!withoutMuscles.isEmpty()) {
            result.put("exercises_without_muscles", withoutMuscles.stream().limit(MAX_MATCHED_NAMES).toList());
        }
        if (rows.isEmpty()) result.put("note", emptyStatsNote(matched));
        return result;
    }

    private static String emptyStatsNote(List<String> matched) {
        return matched.isEmpty()
                ? "No sets match these filters."
                : "Matched " + String.join(", ", matched) + "; no sets of "
                        + (matched.size() == 1 ? "it" : "them") + " match these people, dates and filters.";
    }

    private Object getWorkoutHistory(AiCaller caller, AiToolArgs args) {
        List<Person> people = people(caller, args);
        ZoneId zone = args.zone(caller.zone());
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);
        LocalDate to = args.date("to") != null ? args.date("to") : today;
        LocalDate from = args.date("from") != null ? args.date("from") : to.minusDays(89);
        if (from.isAfter(to)) throw new AiToolGuard.ToolInputException("'from' is after 'to'.");
        if (ChronoUnit.DAYS.between(from, to) >= MAX_HISTORY_DAYS) {
            throw new AiToolGuard.ToolInputException("A date range can span at most a year per call. Ask for one "
                    + "year at a time, or use query_training_stats for longer trends.");
        }
        int limit = args.integer("limit", 25, 1, 25);
        String exerciseName = args.string("exercise_name");
        String notesContain = args.string("notes_contain");
        Cursor cursor = parseCursor(args.string("cursor"));
        Instant start = from.atStartOfDay(zone).toInstant();
        Instant end = to.plusDays(1).atStartOfDay(zone).toInstant();
        // The page ends at the cursor's workout. Its start time is INCLUSIVE here and the tie is broken
        // on (start, id) below: imported workouts share a start time (midday), and an exclusive bound
        // skipped every other workout at that instant.
        if (cursor != null && cursor.startedAt().plusMillis(1).isBefore(end)) end = cursor.startedAt().plusMillis(1);
        Instant floor = subscriptionService.historyFloor(caller.accountId());

        record Found(Person person, HistorySessionDto session) {
        }
        List<Found> found = new ArrayList<>();
        for (Person person : people) {
            historyMonths.load(person.getId(), floor, start, end).values().forEach(month ->
                    month.sessions().forEach(session -> {
                        if (matchesHistory(session, exerciseName, notesContain)
                                && (cursor == null || cursor.isAfter(session))) {
                            found.add(new Found(person, session));
                        }
                    }));
        }
        found.sort(Comparator.comparing((Found f) -> f.session().startedAt()).reversed()
                .thenComparing(f -> f.session().id(), Comparator.reverseOrder()));
        List<Found> page = found.size() > limit ? found.subList(0, limit) : found;
        List<Map<String, Object>> workouts = page.stream().map(f -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("person", f.person().getName());
            row.put("person_id", f.person().getId());
            row.put("date", LocalDate.ofInstant(f.session().startedAt(), zone).toString());
            row.put("started_at", f.session().startedAt().toString());
            if (f.session().endedAt() != null) {
                row.put("minutes", ChronoUnit.MINUTES.between(f.session().startedAt(), f.session().endedAt()));
            }
            row.put("exercises", f.session().entries().stream().map(this::entry).toList());
            return row;
        }).toList();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("from", from.toString());
        result.put("to", to.toString());
        result.put("workouts", workouts);
        HistorySessionDto last = page.isEmpty() ? null : page.get(page.size() - 1).session();
        result.put("next_cursor", found.size() > limit && last != null
                ? last.startedAt().toEpochMilli() + ":" + last.id() : null);
        return result;
    }

    private Map<String, Object> entry(HistoryEntryDto entry) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("exercise", cap(entry.exerciseName(), 100));
        row.put("exercise_id", entry.exerciseId());
        row.put("sets", entry.sets().stream().map(HuddleMcpTools::set).toList());
        if (entry.note() != null) row.put("note", cap(entry.note(), NOTE_CAP));
        return row;
    }

    private static Map<String, Object> set(SetSummaryDto set) {
        Map<String, Object> row = new LinkedHashMap<>();
        if (set.durationSeconds() != null) {
            row.put("seconds", set.durationSeconds());
            if (set.weight() != null && set.weight().signum() > 0) {
                row.put("weight", set.weight());
                row.put("unit", set.unit());
            }
        } else {
            row.put("weight", set.weight());
            row.put("unit", set.unit());
            row.put("reps", set.reps());
        }
        return row;
    }

    private static boolean matchesHistory(HistorySessionDto session, String exerciseName, String notesContain) {
        if (exerciseName != null) {
            // The app's History filter: every word, in any order ("barbell squat").
            boolean any = session.entries().stream()
                    .anyMatch(e -> e.exerciseName() != null && ExerciseSearch.matches(e.exerciseName(), exerciseName));
            if (!any) return false;
        }
        if (notesContain != null) {
            String wanted = notesContain.toLowerCase(Locale.ROOT);
            return session.entries().stream()
                    .anyMatch(e -> e.note() != null && e.note().toLowerCase(Locale.ROOT).contains(wanted));
        }
        return true;
    }

    /** Where the previous page stopped: its last workout's start and id, newest-first order. */
    private record Cursor(Instant startedAt, long sessionId) {

        /** True when the session comes after this cursor in newest-first order (older, or same time and lower id). */
        boolean isAfter(HistorySessionDto session) {
            int byTime = session.startedAt().compareTo(startedAt);
            return byTime < 0 || (byTime == 0 && session.id() < sessionId);
        }
    }

    private static Cursor parseCursor(String cursor) {
        if (cursor == null) return null;
        String[] parts = cursor.split(":");
        try {
            return new Cursor(Instant.ofEpochMilli(Long.parseLong(parts[0])),
                    parts.length > 1 ? Long.parseLong(parts[1]) : Long.MAX_VALUE);
        } catch (NumberFormatException e) {
            throw new AiToolGuard.ToolInputException("'cursor' must be the next_cursor from the previous page.");
        }
    }

    private Object getExerciseDetail(AiCaller caller, AiToolArgs args) {
        Person person = person(caller, args.requiredId("person"));
        Map<Long, ExerciseDto> exercises = exerciseMap(caller);
        Long exerciseId = args.id("exercise_id");
        if (exerciseId == null) {
            String name = args.string("exercise_name");
            if (name == null) throw new AiToolGuard.ToolInputException("Give exercise_id or exercise_name.");
            List<Long> matches = resolveExercise(exercises, name);
            exerciseId = matches.get(0);
        }
        ExerciseDto exercise = exercises.get(exerciseId);
        if (exercise == null) {
            throw new AiToolGuard.ToolInputException("No exercise with id " + exerciseId + ". Use search_exercises.");
        }
        ExerciseSummaryDto summary = statsService.getSummary(caller.access(), person.getId(), exerciseId, null);
        final Long id = exerciseId;
        PersonExerciseDto personal = personExerciseService.listForPerson(caller.access(), person.getId()).stream()
                .filter(p -> p.id().equals(id)).findFirst().orElse(null);
        List<PersonExerciseFieldDto> fields = personExerciseService.listCustomFields(caller.access(), person.getId(), id);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("person", person.getName());
        result.put("exercise", exerciseInfo(exercise));
        result.put("last_workout", summary.lastSession() == null ? null : Map.of(
                "date", LocalDate.ofInstant(summary.lastSession().startedAt(), caller.zone()).toString(),
                "sets", summary.lastSession().sets().stream().map(HuddleMcpTools::set).toList()));
        if (summary.lastSession() != null && summary.lastSession().note() != null) {
            result.put("last_workout_note", cap(summary.lastSession().note(), NOTE_CAP));
        }
        if (summary.best() != null) {
            Map<String, Object> best = new LinkedHashMap<>();
            best.put("weight", summary.best().weight());
            best.put("reps", summary.best().reps());
            best.put("seconds", summary.best().durationSeconds());
            best.put("unit", summary.best().unit());
            best.put("est_1rm", summary.best().est1rm());
            best.put("date", summary.best().sessionStartedAt() == null ? null
                    : LocalDate.ofInstant(summary.best().sessionStartedAt(), caller.zone()).toString());
            result.put("best_set", best);
        }
        if (personal != null) {
            result.put("favourite", personal.isFavorite());
            result.put("tags", personal.tags().stream().map(t -> cap(t.name(), 50)).toList());
            if (personal.note() != null) result.put("standing_note", cap(personal.note(), NOTE_CAP));
        }
        result.put("setup", fields.stream().map(f -> Map.of("name", cap(f.name(), 50),
                "value", cap(f.value() == null ? "" : f.value(), 100))).toList());
        return result;
    }

    private Object getPersonalRecords(AiCaller caller, AiToolArgs args) {
        List<Person> people = people(caller, args);
        String exerciseName = args.string("exercise_name");
        LocalDate since = args.date("since");
        ZoneId zone = caller.zone();
        // The PRs board's measures are held in POUNDS (PrMeasureDto). Every weight goes back in the
        // household's unit and every measure says its unit: unlabelled pound values reached kg
        // households, and the AI read them as kilograms.
        String unit = AiStatsQuery.weightUnit(
                accountRepository.findById(caller.accountId()).map(a -> a.getDefaultUnit()).orElse("lb"));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Person person : people) {
            for (PrRowDto pr : statsService.getPrList(caller.access(), person.getId())) {
                if (exerciseName != null && (pr.exerciseName() == null
                        || !ExerciseSearch.matches(pr.exerciseName(), exerciseName))) {
                    continue;
                }
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("person", person.getName());
                row.put("exercise", cap(pr.exerciseName(), 100));
                row.put("exercise_id", pr.exerciseId());
                boolean recent = since == null;
                if (pr.best() != null) {
                    LocalDate date = pr.best().sessionStartedAt() == null ? null
                            : LocalDate.ofInstant(pr.best().sessionStartedAt(), zone);
                    // Not `recent |= ...`: |= evaluates its right side even when recent is already
                    // true, and isBefore(null) throws -- which broke every call made without `since`.
                    if (since != null && date != null && !date.isBefore(since)) recent = true;
                    Map<String, Object> best = new LinkedHashMap<>();
                    best.put("weight", pr.best().weight());
                    best.put("reps", pr.best().reps());
                    best.put("seconds", pr.best().durationSeconds());
                    best.put("unit", pr.best().unit());
                    best.put("est_1rm", pr.best().est1rm());
                    best.put("date", date == null ? null : date.toString());
                    row.put("best_set", best);
                }
                if (pr.measures() != null) {
                    recent |= putMeasure(row, "heaviest_weight", pr.measures().heaviest(), unit, unit, zone, since);
                    // Session volume is pounds for a loaded exercise, else a rep or second count.
                    String volumeUnit = switch (pr.volumeKind() == null ? "load" : pr.volumeKind()) {
                        case "reps" -> "reps";
                        case "seconds" -> "seconds";
                        default -> unit;
                    };
                    recent |= putMeasure(row, "best_session_volume", pr.measures().sessionVolume(), volumeUnit,
                            unit, zone, since);
                    recent |= putMeasure(row, "most_reps", pr.measures().totalReps(), "reps", unit, zone, since);
                }
                if (recent) rows.add(row);
            }
        }
        return Map.of("unit", unit, "records", rows);
    }

    /**
     * One record measure, with its unit. {@code measureUnit} is "lb"/"kg" for a weight -- the
     * value is held in pounds and converted to the household's unit -- or "reps"/"seconds" for a
     * count, which is passed through.
     */
    private static boolean putMeasure(Map<String, Object> row, String name, com.worktrac.backend.stats.PrMeasureDto measure,
                                      String measureUnit, String householdUnit, ZoneId zone, LocalDate since) {
        if (measure == null || measure.value() == null) return false;
        LocalDate date = measure.sessionStartedAt() == null ? null : LocalDate.ofInstant(measure.sessionStartedAt(), zone);
        boolean weight = "lb".equals(measureUnit) || "kg".equals(measureUnit);
        row.put(name, Map.of(
                "value", weight ? AiStatsQuery.inUnit(measure.value(), householdUnit) : measure.value(),
                "unit", measureUnit,
                "date", date == null ? "" : date.toString()));
        return since != null && date != null && !date.isBefore(since);
    }

    private Object searchExercises(AiCaller caller, AiToolArgs args) {
        String text = args.string("text");
        String muscle = args.string("muscle");
        String tracking = args.choice("tracking_type", List.of("weight", "bodyweight", "time"));
        int limit = args.integer("limit", 20, 1, 50);
        Set<Long> onlyIds = null;
        if (args.flag("favourites_only") || args.string("tag") != null) {
            Person person = person(caller, args.requiredId("person"));
            String tag = args.string("tag");
            onlyIds = personExerciseService.listForPerson(caller.access(), person.getId()).stream()
                    .filter(p -> !args.flag("favourites_only") || p.isFavorite())
                    .filter(p -> tag == null || p.tags().stream().anyMatch(t -> t.name().equalsIgnoreCase(tag)))
                    .map(PersonExerciseDto::id).collect(Collectors.toSet());
        }
        final Set<Long> allowed = onlyIds;
        List<ExerciseDto> candidates = exerciseService.list(caller.access()).stream()
                .filter(e -> allowed == null || allowed.contains(e.id()))
                .filter(e -> muscle == null || musclesOf(e).stream().anyMatch(m -> m.contains(muscle.toLowerCase(Locale.ROOT))))
                .filter(e -> tracking == null || tracking.equals(trackingOf(e)))
                .toList();
        if (text != null) {
            // The app's search (ExerciseSearch): ranked best first, so the limit keeps the best.
            candidates = ExerciseSearch.search(candidates, text, ExerciseDto::name, ExerciseDto::aliases, ExerciseDto::isGlobal);
        } else if (allowed == null) {
            // Browsing everything, like the app's search screen before anything is typed: the
            // household's own exercise hides a library one of the same name. Never in a person's
            // favourites or tags, which list what THEY chose, as the app's picker does.
            candidates = ExerciseSearch.searchable(candidates, ExerciseDto::name, ExerciseDto::isGlobal);
        }
        List<Map<String, Object>> results = candidates.stream()
                .limit(limit)
                .map(this::exerciseInfo)
                .toList();
        return Map.of("exercises", results);
    }

    private Object listRoutines(AiCaller caller, AiToolArgs args) {
        Person person = person(caller, args.requiredId("person"));
        List<Map<String, Object>> routines = routineService.list(caller.access(), person.getId()).stream()
                .map((RoutineDto r) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("name", cap(r.name(), 100));
                    row.put("assigned_by", r.assignedByName());
                    row.put("type", r.routineType());
                    boolean timed = "timed".equals(r.routineType());
                    row.put("exercises", r.exercises().stream().map(e -> {
                        Map<String, Object> ex = new LinkedHashMap<>();
                        ex.put("exercise", cap(e.exerciseName(), 100));
                        ex.put("exercise_id", e.exerciseId());
                        ex.put("target_weight", e.targetWeight());
                        ex.put("target_reps", e.targetReps());
                        ex.put("unit", e.targetUnit());
                        // Only on a timed routine: a standard one keeps step settings hidden (they
                        // survive switching the type back), and the app does not show them there.
                        if (timed) {
                            ex.put("step", e.stepMode() == null ? "not set" : e.stepMode());
                            ex.put("target_seconds", e.targetDurationSeconds());
                            ex.put("rest_after_seconds", e.restAfterSeconds());
                            ex.put("note", cap(e.targetNote(), 200));
                        }
                        return ex;
                    }).toList());
                    return row;
                }).toList();
        return Map.of("person", person.getName(), "routines", routines);
    }

    private Object getBodyWeight(AiCaller caller, AiToolArgs args) {
        Person person = person(caller, args.requiredId("person"));
        LocalDate from = args.date("from");
        LocalDate to = args.date("to");
        ZoneId zone = caller.zone();
        List<Map<String, Object>> entries = checkInService.list(caller.access(), person.getId()).stream()
                .filter(c -> c.bodyWeight() != null)
                .sorted(Comparator.comparing(CheckInDto::enteredAt))
                .map(c -> {
                    LocalDate date = LocalDate.ofInstant(c.enteredAt(), zone);
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("date", date.toString());
                    row.put("weight", c.bodyWeight());
                    row.put("unit", c.bodyWeightUnit());
                    return row;
                })
                .filter(row -> {
                    LocalDate date = LocalDate.parse((String) row.get("date"));
                    return (from == null || !date.isBefore(from)) && (to == null || !date.isAfter(to));
                })
                .toList();
        return Map.of("person", person.getName(), "entries", entries);
    }

    // ── People and exercises ──────────────────────────────────────────────────────────────────

    /** The people this connection may read right now (see AiSharing): granted AND still loggable-for. */
    private List<Person> shared(AiCaller caller) {
        return sharing.stillShareable(caller.access(), store.connectionPersonIds(caller.connectionId()));
    }

    private List<Person> people(AiCaller caller, AiToolArgs args) {
        List<Person> shared = shared(caller);
        List<Long> requested = args.ids("people", MAX_PEOPLE);
        if (requested.isEmpty()) {
            if (shared.size() > MAX_PEOPLE) return shared.subList(0, MAX_PEOPLE);
            return shared;
        }
        List<Person> result = new ArrayList<>();
        for (Long id : requested) {
            result.add(sharedPerson(shared, id));
        }
        return result;
    }

    private Person person(AiCaller caller, Long id) {
        return sharedPerson(shared(caller), id);
    }

    private static Person sharedPerson(List<Person> shared, Long id) {
        return shared.stream().filter(p -> p.getId().equals(id)).findFirst()
                .orElseThrow(() -> new AiToolGuard.ToolInputException("Person " + id + " isn't shared with this "
                        + "connection. Call get_household for the people you can read."));
    }

    private Map<Long, ExerciseDto> exerciseMap(AiCaller caller) {
        return exerciseService.list(caller.access()).stream()
                .collect(Collectors.toMap(ExerciseDto::id, e -> e, (a, b) -> a, LinkedHashMap::new));
    }

    private static List<Long> resolveExercise(Map<Long, ExerciseDto> exercises, String name) {
        String wanted = name.toLowerCase(Locale.ROOT).strip();
        List<Long> exact = exercises.values().stream()
                .filter(e -> e.name().equalsIgnoreCase(wanted)
                        || (e.aliases() != null && e.aliases().stream().anyMatch(a -> a.equalsIgnoreCase(wanted))))
                .map(ExerciseDto::id).toList();
        if (!exact.isEmpty()) return exact;
        // Otherwise the app's ranking, best first (exercise detail reads the first). Hiding none: a
        // library exercise's sets count even beside the household's own of the same name.
        List<Long> partial = ExerciseSearch.ranked(List.copyOf(exercises.values()), name, ExerciseDto::name,
                ExerciseDto::aliases).stream().map(ExerciseDto::id).toList();
        if (partial.isEmpty()) {
            throw new AiToolGuard.ToolInputException("No exercise called '" + name + "'. Use search_exercises to find it.");
        }
        return partial;
    }

    private static List<String> musclesOf(ExerciseDto exercise) {
        List<String> muscles = new ArrayList<>();
        if (exercise.primaryMuscles() != null) exercise.primaryMuscles().forEach(m -> muscles.add(m.toLowerCase(Locale.ROOT)));
        if (exercise.secondaryMuscles() != null) exercise.secondaryMuscles().forEach(m -> muscles.add(m.toLowerCase(Locale.ROOT)));
        return muscles;
    }

    /** The app's tracking type in the three words the tools use. */
    private static String trackingOf(ExerciseDto exercise) {
        String type = exercise.trackingType() == null ? "" : exercise.trackingType().toUpperCase(Locale.ROOT);
        if (type.contains("DURATION") || type.contains("TIME")) return "time";
        if ("BODYWEIGHT".equalsIgnoreCase(exercise.loadType())) return "bodyweight";
        return "weight";
    }

    private Map<String, Object> exerciseInfo(ExerciseDto exercise) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", exercise.id());
        row.put("name", cap(exercise.name(), 100));
        if (exercise.aliases() != null && !exercise.aliases().isEmpty()) row.put("other_names", exercise.aliases());
        row.put("tracking", trackingOf(exercise));
        row.put("primary_muscles", exercise.primaryMuscles() == null ? List.of() : exercise.primaryMuscles());
        row.put("secondary_muscles", exercise.secondaryMuscles() == null ? List.of() : exercise.secondaryMuscles());
        row.put("household_exercise", !exercise.isGlobal());
        String video = videoUrl(exercise.video());
        if (video != null) row.put("video", video);
        return row;
    }

    private static String videoUrl(ExerciseVideoDto video) {
        if (video == null || video.videoId() == null || !"youtube".equalsIgnoreCase(video.provider())) return null;
        String url = "https://www.youtube.com/watch?v=" + video.videoId();
        return video.startSeconds() == null ? url : url + "&t=" + video.startSeconds() + "s";
    }

    private static String cap(String text, int max) {
        if (text == null) return null;
        return text.length() <= max ? text : text.substring(0, max) + "…";
    }

    // ── Tool plumbing ─────────────────────────────────────────────────────────────────────────

    @FunctionalInterface
    private interface Body {
        Object apply(AiCaller caller, AiToolArgs args);
    }

    private SyncToolSpecification tool(String name, String title, String description, Map<String, Object> inputSchema,
                                       Body body) {
        Tool tool = Tool.builder()
                .name(name)
                .title(title)
                .description(description)
                .inputSchema(inputSchema)
                // Read-only, never destructive, safe to repeat, and closed-world: it reads only
                // Huddle. Both directories check these and that they match what the tool does.
                .annotations(new ToolAnnotations(title, true, false, true, false, null))
                .build();
        return SyncToolSpecification.builder()
                .tool(tool)
                .callHandler((context, request) -> guard.run(context, name, caller -> readOnly.execute(status ->
                        body.apply(caller, new AiToolArgs(request.arguments())))))
                .build();
    }

    private static Map<String, Object> schema(Map<String, Object> properties) {
        return schema(properties, List.of());
    }

    private static Map<String, Object> schema(Map<String, Object> properties, List<String> required) {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", properties);
        if (!required.isEmpty()) schema.put("required", required);
        schema.put("additionalProperties", false);
        return schema;
    }

    private static Map<String, Object> idList(String description) {
        return Map.of("type", "array", "items", Map.of("type", "integer"), "description", description);
    }

    private static Map<String, Object> stringList(String description) {
        return Map.of("type", "array", "items", Map.of("type", "string"), "description", description);
    }

    private static Map<String, Object> enumList(String description, List<String> values) {
        return Map.of("type", "array", "items", Map.of("type", "string", "enum", values), "description", description);
    }

    private static Map<String, Object> enumString(String description, List<String> values) {
        return Map.of("type", "string", "enum", values, "description", description);
    }

    private static Map<String, Object> dateString(String description) {
        return Map.of("type", "string", "format", "date", "description", description);
    }

    private static Map<String, Object> timeZone() {
        return Map.of("type", "string", "description",
                "The person's IANA time zone, e.g. America/Chicago. Default: the one saved when they connected.");
    }

}
