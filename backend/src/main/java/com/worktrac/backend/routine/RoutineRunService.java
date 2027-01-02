package com.worktrac.backend.routine;

import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.stats.SetMeasures;
import com.worktrac.backend.workoutsession.WorkoutSession;
import com.worktrac.backend.workoutsession.WorkoutSessionRepository;
import com.worktrac.backend.workoutset.LogSetRoutineRun;
import com.worktrac.backend.workoutset.WorkoutSet;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Routine runs (phase 1d): one time a person ran one of their routines.
 *
 * <h2>Named by the device, opened by the first set</h2>
 *
 * Starting a routine writes nothing. The device mints a key, every live set logged while the routine
 * runs carries it ({@link LogSetRoutineRun}), and {@link #attach} opens the run the first time the
 * server sees the key -- the way {@code WorkoutSessionService.getOrCreateLiveSession} opens a workout
 * on its first set. So starting a routine works identically in every connectivity mode, nothing waits
 * on the network, and there is no new kind of offline write. Finishing the run is one ordinary queued
 * write ({@link #end}).
 *
 * <h2>Nothing here may refuse a set</h2>
 *
 * {@link #attach} runs inside a live set's write, and a definitive 4xx permanently discards a set the
 * outbox may have held through a whole outage. So every doubt resolves to keeping the set and
 * dropping only the routine detail: a malformed key, another person's run, a step no longer in the
 * routine. {@link #end} is equally lenient: ending a run the server has never seen (nothing was
 * logged in it) is a no-op, never a 404.
 */
@Service
public class RoutineRunService {

    static final int KEY_MAX = 64;
    static final int NAME_MAX = RoutineService.NAME_MAX;

    /**
     * The step stored on a set whose exercise is known not to be in the run's routine. Not null, because
     * null means nobody knows: every set saved before the server decided steps, and a set whose step was
     * removed before it arrived. History keeps those with their routine. HistoryMonths reads this value.
     */
    public static final long NOT_IN_ROUTINE = 0L;

    private final RoutineRunRepository runRepository;
    private final RoutineRepository routineRepository;
    private final RoutineExerciseRepository stepRepository;
    private final PersonService personService;
    private final RoutineTargets targets;
    private final RoutineRunPlans plans;
    private final WorkoutSessionRepository workoutSessionRepository;
    private final SubscriptionService subscriptionService;
    private final Clock clock;

    public RoutineRunService(RoutineRunRepository runRepository, RoutineRepository routineRepository,
                             RoutineExerciseRepository stepRepository, PersonService personService,
                             WorkoutSessionRepository workoutSessionRepository,
                             SubscriptionService subscriptionService, RoutineTargets targets,
                             RoutineRunPlans plans, Clock clock) {
        this.runRepository = runRepository;
        this.routineRepository = routineRepository;
        this.stepRepository = stepRepository;
        this.personService = personService;
        this.workoutSessionRepository = workoutSessionRepository;
        this.subscriptionService = subscriptionService;
        this.targets = targets;
        this.plans = plans;
        this.clock = clock;
    }

    /**
     * Places a not-yet-saved live set in its routine run, opening the run if this is the first the
     * server has heard of it, and names the workout's routine for History. Runs inside the caller's
     * write transaction; does nothing at all when the set carries no run.
     *
     * <p>⚠️ Two first sets of one run racing (the same set replayed while its first copy is still in
     * flight, which is what lie-fi produces) both find no run, and the second insert hits
     * UX_routine_runs_client_key. {@code WorkoutSetService.answeringConcurrentCopies} answers that copy
     * with the set that won, exactly as it does for the set's own key.
     */
    public void attach(Person person, WorkoutSession session, WorkoutSet set, LogSetRoutineRun ref,
                       Instant loggedAt) {
        String key = cleanKey(ref == null ? null : ref.key());
        if (key == null) {
            return;
        }
        RoutineRun run = runRepository.findByClientKey(key).orElse(null);
        if (run == null) {
            run = runRepository.saveAndFlush(open(person, key, ref, loggedAt));
            targets.keepForRun(run, ref.programWorkoutId());
        } else if (!run.getPersonId().equals(person.getId())) {
            // Another person's run. A device names a run per person -- people who start a family routine
            // together each get their own run, tied by its group key (phase 2b) -- so this is a forged
            // or confused key: keep the set, outside any run.
            return;
        }
        if (run.getWorkoutSessionId() != null && !run.getWorkoutSessionId().equals(session.getId())) {
            // The run already belongs to another workout, and this set landed elsewhere: done too long
            // after that workout for sessionForRoutineSet to put it there. It is not part of the run
            // (Duet run, Dec 8: a set logged by hand the next morning, while the run's review still
            // waited, carried its key and renamed that morning's workout after the routine). Keep the
            // set, outside any run, and leave this workout's name alone.
            return;
        }
        Long step = stepOf(run, set, ref.stepId());
        set.placeInRoutineRun(run.getId(), step);
        // A set done at a step in the warm-up is a warm-up (Nate, 2026-12-28), whichever app or Watch sent it. Only
        // at the step it was logged at: an exercise opened from the list, that the routine also warms up with, may
        // be the real thing.
        if (step != null && step.equals(ref.stepId()) && stepRepository.existsByIdAndSection(step, RoutineExercise.WARMUP)) {
            set.setWarmup(true);
        }
        run.belongToWorkout(session.getId());
        session.nameRoutineIfUnnamed(run.getRoutineName());
    }

    /**
     * The step a set was done at: the one the device named, else the routine's first step for the set's
     * exercise, else the step it stands in for (an alternative, or the one this person does there), else
     * {@link #NOT_IN_ROUTINE}; or null when that can't be told, because the routine or the
     * step the device named is gone (removed while the set waited to send). The device names a step only when the exercise was opened from the routine's
     * own row, so one opened from the exercise list arrived with none, and History, which groups by this,
     * would list one of the routine's own exercises as added to it. Decided here rather than on the
     * device so installed apps that never update are right too.
     */
    private Long stepOf(RoutineRun run, WorkoutSet set, Long named) {
        if (run.getRoutineId() == null || !routineRepository.existsById(run.getRoutineId())) {
            return null;
        }
        if (named != null && stepRepository.existsByIdAndRoutine_Id(named, run.getRoutineId())) {
            return named;
        }
        return stepRepository.findFirstByRoutine_IdAndExercise_IdOrderBySortOrderAscIdAsc(
                        run.getRoutineId(), set.getExercise().getId())
                .map(RoutineExercise::getId)
                .or(() -> stepRepository.findStepsItStandsInAt(run.getRoutineId(), run.getPersonId(),
                        set.getExercise().getId()).stream().findFirst())
                .orElse(named == null ? NOT_IN_ROUTINE : null);
    }

    /**
     * The workout a set of this run belongs in (phase 5), or null when the run is not known yet or has
     * none. Read before the set is placed, so it never opens anything; only the person's own run counts.
     */
    public Long workoutOf(Person person, LogSetRoutineRun ref) {
        String key = cleanKey(ref == null ? null : ref.key());
        if (key == null) {
            return null;
        }
        return runRepository.findByClientKeyAndPersonId(key, person.getId())
                .map(RoutineRun::getWorkoutSessionId)
                .orElse(null);
    }

    /**
     * When this run began, as its device says, if its routine is a TIMED one the person can see; otherwise null.
     * A timed routine's workout starts when the routine does, and one started on the Apple Watch sends no start
     * (WorkoutSessionService#sessionForRoutineSet asks only when a set opens a workout). A self-paced routine's
     * workout starts at its first set, on every device.
     */
    public Instant timedStart(Person person, LogSetRoutineRun ref) {
        if (ref == null || ref.routineId() == null || ref.startedAt() == null) {
            return null;
        }
        return routineRepository.findVisibleTo(ref.routineId(), person.getId(), person.getAccount().getId(),
                        person.getAccount().isMembersSeeEveryone())
                .filter(Routine::isTimed)
                .map(routine -> ref.startedAt())
                .orElse(null);
    }

    /**
     * Opens a timed routine's run when it STARTS (phase 5, POST .../sessions/live/start), tied to the
     * workout the start opened or joined, and names that workout's routine. Like {@link #attach}, every
     * doubt keeps the start and drops only the routine detail; a run already open (a replayed start, or
     * a set that got there first) is only tied, never re-opened. Runs inside the caller's transaction.
     */
    public void openAtStart(Person person, WorkoutSession session, LogSetRoutineRun ref, Instant startedAt) {
        String key = cleanKey(ref == null ? null : ref.key());
        if (key == null) {
            return;
        }
        RoutineRun run = runRepository.findByClientKey(key).orElse(null);
        if (run == null) {
            run = runRepository.saveAndFlush(open(person, key, ref, startedAt));
            targets.keepForRun(run, ref.programWorkoutId());
        } else if (!run.getPersonId().equals(person.getId())) {
            return;
        }
        run.belongToWorkout(session.getId());
        session.nameRoutineIfUnnamed(run.getRoutineName());
    }

    private RoutineRun open(Person person, String key, LogSetRoutineRun ref, Instant loggedAt) {
        // Only a routine on the person's list is recorded -- their own, or a Family routine of their
        // household (phase 2a) where people see each other, the rule the Routines list reads by; a routine since deleted (or never theirs) leaves the run naming no
        // routine, but still named for History.
        Routine routine = ref.routineId() == null
                ? null
                : routineRepository.findVisibleTo(ref.routineId(), person.getId(), person.getAccount().getId(),
                                person.getAccount().isMembersSeeEveryone())
                        .orElse(null);
        String name = cleanName(ref.routineName());
        if (name == null) {
            name = routine != null ? routine.getName() : "Routine";
        }
        // The device's start, unless it is missing or after the set itself (a skewed clock): a run
        // cannot start after its own first set.
        Instant startedAt = ref.startedAt() == null || ref.startedAt().isAfter(loggedAt) ? loggedAt : ref.startedAt();
        RoutineRunRepository.ProgramOfRun program = ref.programWorkoutId() == null ? null
                : runRepository.findProgramOf(ref.programWorkoutId(), person.getId()).orElse(null);
        return new RoutineRun(person.getId(), key, routine == null ? null : routine.getId(), name, startedAt,
                cleanKey(ref.groupKey()), routine == null ? null : plans.keep(person.getId(), routine),
                program, program == null ? null : weekOf(ref, program));
    }

    // The week the device was showing, which counts the times around; else the workout's own.
    private static int weekOf(LogSetRoutineRun ref, RoutineRunRepository.ProgramOfRun program) {
        return ref.programWeek() == null || ref.programWeek() < 1 ? program.getWeek() : ref.programWeek();
    }

    /**
     * Ends a run: the first end wins, and an end the server cannot place (no run under that key for
     * this person -- nothing was logged in it) is quietly nothing. The time is the device's, kept
     * between the run's start and now.
     *
     * <p>A run that ends with no set in it takes its name back off the workout. A timed routine names the
     * workout when it starts, so one that was discarded left History calling a workout logged by hand
     * after it. No "discarded" flag is needed: a set of the run still on its way names the workout again
     * when it lands ({@link #attach}).
     */
    @Transactional
    public void end(AccountAccess access, Long personId, String key, Instant endedAt) {
        Person person = personService.requireWritablePerson(personId, access);
        String clean = cleanKey(key);
        if (clean == null) {
            return;
        }
        // The lock a live set is saved under, taken before anything is read: a set landing between "has
        // this run any sets?" and the rename would lose its workout's name, or write the old one back.
        workoutSessionRepository.lockPersonForLiveSession(person.getId());
        runRepository.findByClientKeyAndPersonId(clean, person.getId()).ifPresent(run -> {
            Instant now = clock.instant();
            Instant at = endedAt == null || endedAt.isAfter(now) ? now : endedAt;
            run.endAt(at.isBefore(run.getStartedAt()) ? run.getStartedAt() : at);
            if (run.getWorkoutSessionId() != null && !runRepository.hasSets(person.getId(), run.getId())) {
                String next = runRepository.findNamesOfRunsWithSetsIn(person.getId(), run.getWorkoutSessionId())
                        .stream().findFirst().orElse(null);
                workoutSessionRepository.renameRoutine(run.getWorkoutSessionId(), person.getId(),
                        run.getRoutineName(), next);
            }
        });
    }

    /**
     * What the Routines list shows about each routine's runs. {@code lastTogether} (phase 2b) is who
     * did the latest run together, the person included: the people "Who's doing this?" ticks next
     * time. Empty when that run was started alone.
     */
    public record Tally(int timesDone, Instant lastDoneAt, String lastRunKey, List<Long> lastTogether) {

        private Tally with(Tally other) {
            Tally latest = other.lastDoneAt().isAfter(lastDoneAt) ? other : this;
            return new Tally(timesDone + other.timesDone(), latest.lastDoneAt(), latest.lastRunKey(), latest.lastTogether());
        }
    }

    /**
     * Per routine id, for every routine of this person's that has been done. A listed routine's count the times it was
     * done through a program's copy of it, however that copy was changed (Nate, 2027-01-01); a copy's are its own, until
     * {@link #ofCopy}. One statement. Never
     * clamped to the Free-tier window: see {@link #report} for why the count is the person's whole
     * history.
     */
    public Map<Long, Tally> tallies(Long personId, Long accountId) {
        Map<Long, Tally> out = new HashMap<>();
        Map<Long, List<Long>> together = new HashMap<>();
        Map<Long, Long> listedOf = new HashMap<>();
        for (Object[] row : runRepository.tallyByRoutine(personId, accountId)) {
            Long routineId = ((Number) row[0]).longValue();
            List<Long> people = together.computeIfAbsent(routineId, id -> new ArrayList<>());
            if (row[4] != null) {
                people.add(((Number) row[4]).longValue());
            }
            out.putIfAbsent(routineId, new Tally(((Number) row[1]).intValue(), utcInstant(row[2]), (String) row[3], people));
            if (row[5] != null) {
                listedOf.put(routineId, ((Number) row[5]).longValue());
            }
        }
        listedOf.forEach((copy, listed) -> out.merge(listed, out.get(copy), Tally::with));
        return out;
    }

    /**
     * What a program's own copy shows: how often and when last are the routine's, the same as on the Routines list. Who
     * was in is the copy's alone, so the first time in a program still offers everybody doing it.
     */
    public static Tally ofCopy(Map<Long, Tally> tallies, Routine copy) {
        Tally routine = tallies.get(copy.getSourceRoutineId());
        Tally own = tallies.get(copy.getId());
        return routine == null ? own : new Tally(routine.timesDone(), routine.lastDoneAt(), routine.lastRunKey(),
                own == null ? List.of() : own.lastTogether());
    }

    @Transactional(readOnly = true)
    public RoutineReportDto report(AccountAccess access, Long personId, Long routineId) {
        Person person = personService.requireVisiblePerson(personId, access);
        // The person's own routine, or a Family routine on their list (phase 2a): either way the report
        // is THIS person's runs of it.
        Routine routine = routineRepository.findVisibleTo(routineId, person.getId(), access.accountId(),
                        access.membersSeeEveryone())
                .orElseThrow(() -> new NotFoundException("We couldn't find that routine."));

        List<Long> routineIds = withProgramCopies(List.of(listedIdOf(routine))).keySet().stream().toList();
        List<RoutineRun> runs = runRepository.findDoneRuns(person.getId(), routineIds);
        List<WorkoutSet> sets = runRepository.findSetsInRuns(person.getId(), routineIds);
        Map<Long, List<WorkoutSet>> setsByRun = new HashMap<>();
        for (WorkoutSet set : sets) {
            setsByRun.computeIfAbsent(set.getRoutineRunId(), id -> new ArrayList<>()).add(set);
        }

        // The Free-tier window (billing.md), applied to the runs SHOWN: their lengths, their sets
        // and every step's points -- the workouts themselves, which History shows the same 90 days
        // of. A read filter only; nothing is touched, so going Plus again brings every run back.
        //
        // How often and when last are deliberately NOT clamped, here or on the Routines list
        // (tallies): they are what "1st time" on Routine complete is counted from, and telling
        // somebody their 20th run is their first is the same lie as a PR they did not set -- which
        // is why PR detection reads full history on Free too. Clamped, a routine last done four
        // months ago would also read "Not done yet", the "looks complete" failure the window
        // notice exists to prevent. The report says what it covers with that notice.
        //
        // Keyed on the run's start, as History keys a workout on the session's.
        Instant floor = subscriptionService.historyFloor(access.accountId());
        List<RoutineRun> shown = floor == null
                ? runs
                : runs.stream().filter(run -> SubscriptionService.isVisible(floor, run.getStartedAt())).toList();

        List<RoutineReportDto.Run> allRuns = new ArrayList<>();
        long measuredTotal = 0;
        int measured = 0;
        for (RoutineRun run : shown) {
            List<WorkoutSet> runSets = setsByRun.getOrDefault(run.getId(), List.of());
            Long seconds = runSeconds(run, runSets);
            if (seconds != null) {
                measuredTotal += seconds;
                measured++;
            }
            allRuns.add(new RoutineReportDto.Run(run.getStartedAt(), seconds,
                    (int) runSets.stream().filter(SetMeasures::isWorkingSet).count()));
        }
        List<RoutineRun> recent = shown.subList(Math.max(0, shown.size() - RoutineReportDto.RECENT_RUNS), shown.size());

        List<RoutineReportDto.Step> steps = new ArrayList<>();
        for (RoutineExercise step : routine.getExercises()) {
            // One line per exercise done at the step: 40 push-ups and 12 knee push-ups are two records, never
            // one that went down. The step's own is first, and is left out when they only ever do another.
            Map<Long, Exercise> done = new LinkedHashMap<>();
            for (RoutineRun run : recent) {
                setsByRun.getOrDefault(run.getId(), List.of()).stream()
                        .filter(s -> countsAt(step, s))
                        .forEach(s -> done.putIfAbsent(s.getExercise().getId(), s.getExercise()));
            }
            List<Exercise> lines = new ArrayList<>();
            if (done.isEmpty() || done.containsKey(step.getExercise().getId())) {
                lines.add(step.getExercise());
            }
            done.values().stream().filter(e -> !e.getId().equals(step.getExercise().getId())).forEach(lines::add);
            for (Exercise exercise : lines) {
                steps.add(reportStep(step, exercise, recent, setsByRun));
            }
        }

        return new RoutineReportDto(
                routine.getId(),
                routine.getName(),
                runs.size(),
                runs.isEmpty() ? null : runs.get(runs.size() - 1).getStartedAt(),
                runs.isEmpty() ? List.of() : who(access, person, routineIds, shown),
                measured == 0 ? null : Math.round((double) measuredTotal / measured),
                allRuns.subList(Math.max(0, allRuns.size() - RoutineReportDto.RECENT_RUNS), allRuns.size()),
                steps,
                others(access, person, routine, floor));
    }

    // A step in the warm-up is done by its warm-ups; at any other, a set marked as one counts for nothing.
    private static boolean countsAt(RoutineExercise step, WorkoutSet set) {
        return step.getId().equals(set.getRoutineStepId())
                && (SetMeasures.isWorkingSet(set) || RoutineExercise.WARMUP.equals(step.getSection()));
    }

    private static RoutineReportDto.Step reportStep(RoutineExercise step, Exercise exercise, List<RoutineRun> recent,
                                                    Map<Long, List<WorkoutSet>> setsByRun) {
        List<RoutineReportDto.Point> points = new ArrayList<>();
        for (RoutineRun run : recent) {
            List<WorkoutSet> atStep = setsByRun.getOrDefault(run.getId(), List.of()).stream()
                    .filter(s -> countsAt(step, s) && exercise.getId().equals(s.getExercise().getId()))
                    .toList();
            if (!atStep.isEmpty()) {
                WorkoutSet best = best(atStep);
                points.add(new RoutineReportDto.Point(run.getStartedAt(), best.getWeight(), best.getReps(),
                        best.getDurationSeconds(), best.getUnit(), atStep.size()));
            }
        }
        boolean own = exercise.getId().equals(step.getExercise().getId());
        return new RoutineReportDto.Step(step.getId(), exercise.getId(), exercise.getName(),
                exercise.isDurationTracked(), points, own ? null : step.getExercise().getName());
    }

    // Everyone else with this routine, latest done first, then those who haven't by name. Read through
    // PersonService's own rule, so a client who can't see the others never learns who has the routine.
    private List<RoutineReportDto.Other> others(AccountAccess access, Person person, Routine routine, Instant floor) {
        if (!access.has(Permission.VIEW_OTHER_PEOPLE)) {
            return List.of();
        }
        Map<Long, Routine> copies = new LinkedHashMap<>();
        for (Routine copy : routineRepository.findCopiesHeldByOthers(access.accountId(), person.getId(),
                routine.getId(), access.userId(), routine.getName(), routine.getCreatedAt())) {
            copies.put(copy.getId(), copy);
        }
        List<Long> held = new ArrayList<>(copies.keySet());
        held.add(listedIdOf(routine));
        Map<Long, Routine> inPrograms = withProgramCopies(held);

        Map<Long, List<RoutineRun>> runsByPerson = new HashMap<>();
        Map<Long, String> names = new LinkedHashMap<>();
        copies.values().forEach(copy -> names.put(copy.getPerson().getId(), copy.getPerson().getName()));
        if (routine.isFamily()) {
            // On everybody's Routines tab, so everybody has it.
            personService.list(access).stream().filter(p -> !p.id().equals(person.getId()))
                    .forEach(p -> names.putIfAbsent(p.id(), p.name()));
        }
        for (Object[] row : runRepository.findDoneRunsByOthers(inPrograms.keySet(), access.accountId(), person.getId())) {
            names.putIfAbsent((Long) row[0], (String) row[1]);
            runsByPerson.computeIfAbsent((Long) row[0], id -> new ArrayList<>()).add((RoutineRun) row[2]);
        }
        if (names.isEmpty()) {
            return List.of();
        }

        List<Long> latestRunIds = runsByPerson.values().stream().map(runs -> runs.getLast().getId()).toList();
        Map<Long, Set<String>> stepsDone = new HashMap<>();
        if (!latestRunIds.isEmpty()) {
            for (Object[] row : runRepository.findStepsWithSets(latestRunIds)) {
                Long stepId = (Long) row[1];
                if (stepId != null && stepId == NOT_IN_ROUTINE) {
                    continue; // added on the day, not one of the routine's
                }
                stepsDone.computeIfAbsent((Long) row[0], id -> new HashSet<>())
                        .add(stepId == null ? "exercise-" + row[2] : "step-" + stepId);
            }
        }

        List<RoutineReportDto.Other> others = new ArrayList<>();
        names.forEach((personId, name) -> {
            List<RoutineRun> runs = runsByPerson.getOrDefault(personId, List.of());
            RoutineRun latest = runs.isEmpty() ? null : runs.getLast();
            // The steps of what they did: their own copy as it is now, or this routine.
            Routine theirs = latest != null ? stepsOf(latest.getRoutineId(), copies, inPrograms, routine)
                    : copies.values().stream().filter(c -> c.getPerson().getId().equals(personId))
                            .findFirst().orElse(routine);
            Integer done = latest == null || !SubscriptionService.isVisible(floor, latest.getStartedAt())
                    ? null
                    : stepsDone.getOrDefault(latest.getId(), Set.of()).size();
            // An exercise taken out since that run still counted then.
            int exercises = Math.max(theirs.getExercises().size(), done == null ? 0 : done);
            others.add(new RoutineReportDto.Other(personId, name, runs.size(),
                    latest == null ? null : latest.getStartedAt(), done, exercises));
        });
        others.sort(Comparator.comparing(RoutineReportDto.Other::lastDoneAt,
                Comparator.nullsLast(Comparator.<Instant>reverseOrder()))
                .thenComparing(RoutineReportDto.Other::name));
        return others;
    }

    // The routine a program's own copy was made from, or the routine itself: what both their numbers are counted under.
    private static Long listedIdOf(Routine routine) {
        return routine.isProgramsCopy() ? routine.getSourceRoutineId() : routine.getId();
    }

    // These routines' ids, and the copies programs made of them with what each holds (null for one given).
    private Map<Long, Routine> withProgramCopies(List<Long> listedIds) {
        Map<Long, Routine> all = new LinkedHashMap<>();
        listedIds.forEach(id -> all.put(id, null));
        routineRepository.findProgramCopiesOf(listedIds).forEach(copy -> all.put(copy.getId(), copy));
        return all;
    }

    private static Routine stepsOf(Long routineId, Map<Long, Routine> copies, Map<Long, Routine> inPrograms, Routine routine) {
        Routine theirs = copies.getOrDefault(routineId, inPrograms.get(routineId));
        return theirs == null ? routine : theirs;
    }

    // The report's "Who": this person, then everyone who did one of the runs shown with them (phase
    // 2b), by name. Only this person where household members don't see each other (a Pro practice's
    // private clients), whatever was recorded before it became one.
    private List<String> who(AccountAccess access, Person person, List<Long> routineIds, List<RoutineRun> shown) {
        List<String> names = new ArrayList<>();
        names.add(person.getName());
        if (!access.membersSeeEveryone()) {
            return names;
        }
        Set<Long> shownTogether = shown.stream().filter(run -> run.getGroupKey() != null)
                .map(RoutineRun::getId).collect(Collectors.toSet());
        if (shownTogether.isEmpty()) {
            return names;
        }
        // By id, since two people can share a name; the query's order is kept.
        Map<Long, String> others = new LinkedHashMap<>();
        for (Object[] row : runRepository.findTogetherWith(person.getId(), routineIds, access.accountId())) {
            Long otherId = (Long) row[2];
            if (shownTogether.contains((Long) row[0]) && !otherId.equals(person.getId())) {
                others.put(otherId, (String) row[1]);
            }
        }
        names.addAll(others.values());
        return names;
    }

    // How long a run took: its start to its end, or -- never ended (the workout was ended from the
    // session bar, or the app was closed) -- to its last set. Null when there is nothing to measure.
    static Long runSeconds(RoutineRun run, List<WorkoutSet> sets) {
        Instant end = run.getEndedAt();
        if (end == null) {
            end = sets.stream().map(WorkoutSet::getCreatedAt).max(Instant::compareTo).orElse(null);
        }
        if (end == null) {
            return null;
        }
        long seconds = Duration.between(run.getStartedAt(), end).getSeconds();
        return seconds <= 0 ? null : seconds;
    }

    // The step's best set in one run: for a Time exercise the longest; otherwise the heaviest (compared
    // in pounds, so a kg set and an lb set rank honestly), then the most reps.
    static WorkoutSet best(List<WorkoutSet> sets) {
        WorkoutSet best = sets.get(0);
        for (WorkoutSet set : sets) {
            if (set.getDurationSeconds() != null || best.getDurationSeconds() != null) {
                int a = set.getDurationSeconds() == null ? 0 : set.getDurationSeconds();
                int b = best.getDurationSeconds() == null ? 0 : best.getDurationSeconds();
                if (a > b) {
                    best = set;
                }
                continue;
            }
            int byWeight = pounds(set).compareTo(pounds(best));
            if (byWeight > 0 || (byWeight == 0 && set.getReps() > best.getReps())) {
                best = set;
            }
        }
        return best;
    }

    private static BigDecimal pounds(WorkoutSet set) {
        return "kg".equals(set.getUnit()) ? set.getWeight().multiply(new BigDecimal("2.20462")) : set.getWeight();
    }

    static String cleanKey(String key) {
        if (key == null) {
            return null;
        }
        String trimmed = key.trim();
        return trimmed.isEmpty() || trimmed.length() > KEY_MAX ? null : trimmed;
    }

    static String cleanName(String name) {
        if (name == null || name.isBlank()) {
            return null;
        }
        String trimmed = name.trim();
        return trimmed.length() > NAME_MAX ? trimmed.substring(0, NAME_MAX).stripTrailing() : trimmed;
    }

    private static Instant utcInstant(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Timestamp ts) {
            return ts.toLocalDateTime().toInstant(ZoneOffset.UTC);
        }
        if (value instanceof LocalDateTime ldt) {
            return ldt.toInstant(ZoneOffset.UTC);
        }
        if (value instanceof Instant instant) {
            return instant;
        }
        throw new IllegalStateException("Unexpected timestamp type " + value.getClass());
    }
}
