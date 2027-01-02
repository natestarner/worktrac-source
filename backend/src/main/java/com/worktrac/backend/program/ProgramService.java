package com.worktrac.backend.program;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.account.EarlyAccessFeature;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MemberPersonName;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import com.worktrac.backend.routine.PlanTarget;
import com.worktrac.backend.routine.ProgramRoutines;
import com.worktrac.backend.routine.ProgramStepTarget;
import com.worktrac.backend.routine.ProgramTargets;
import com.worktrac.backend.routine.Routine;
import com.worktrac.backend.routine.RoutineExercise;
import com.worktrac.backend.routine.RoutineRequest;
import com.worktrac.backend.routine.RoutinesInUse;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.stream.Collectors;

/**
 * Programs (V215 to V219): making them, who is doing them, and what they did.
 *
 * <h2>It stores facts and never says what is next</h2>
 *
 * Nate, 2026-12-27: "Build it in a way that is flexible enough to add or change direction later". So which
 * workout is next, what counts as done and when a week is over are the app's to work out, in one function
 * ({@code programPlan.js}), from the program and the entries. A rule written here as well would be a second
 * one to keep in step, and couldn't be changed without converting people's programs.
 *
 * <h2>A routine in a program is still a routine</h2>
 *
 * Steps, targets, the timed player, runs and reports are the routine's own. The program has its own copy of each, so
 * changing one inside a program changes that program alone (Nate, 2026-12-30), and {@link ProgramRoutines} is the one
 * way from here to routines.
 */
@Service
public class ProgramService {

    static final int KEY_MAX = 64;
    private static final Set<String> KINDS =
            Set.of(ProgramEntry.DONE, ProgramEntry.SKIPPED, ProgramEntry.UNDONE, ProgramEntry.GO_TO);

    private final ProgramRepository programRepository;
    private final ProgramPersonRepository programPersonRepository;
    private final ProgramEntryRepository entryRepository;
    private final ProgramRoutines programRoutines;
    private final ProgramTargets programTargets;
    private final PersonService personService;
    private final AccountRepository accountRepository;
    private final AccountMembershipRepository membershipRepository;
    private final QuotaService quotaService;
    private final Covers covers;
    private final RoutinesInUse inUse;
    private final Clock clock;

    public ProgramService(ProgramRepository programRepository, ProgramPersonRepository programPersonRepository,
                          ProgramEntryRepository entryRepository, ProgramRoutines programRoutines,
                          ProgramTargets programTargets, PersonService personService, AccountRepository accountRepository,
                          AccountMembershipRepository membershipRepository, QuotaService quotaService, Covers covers,
                          RoutinesInUse inUse, Clock clock) {
        this.inUse = inUse;
        this.programRepository = programRepository;
        this.programPersonRepository = programPersonRepository;
        this.entryRepository = entryRepository;
        this.programRoutines = programRoutines;
        this.programTargets = programTargets;
        this.personService = personService;
        this.accountRepository = accountRepository;
        this.membershipRepository = membershipRepository;
        this.quotaService = quotaService;
        this.covers = covers;
        this.clock = clock;
    }

    // ── Reading ────────────────────────────────────────────────────────────────────────────────

    /**
     * This person's programs, newest first. Their routines come with the person's routines
     * ({@code RoutineService#list}), so an app that has read both lists can do a program offline.
     */
    @Transactional(readOnly = true)
    public List<ProgramDto> list(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        return toDtos(access, person, programRepository.findListedFor(person.getId(), access.accountId(),
                access.membersSeeEveryone()));
    }

    ProgramDto single(AccountAccess access, Person person, Program program) {
        return toDtos(access, person, List.of(program)).getFirst();
    }

    private List<ProgramDto> toDtos(AccountAccess access, Person person, List<Program> programs) {
        if (programs.isEmpty()) {
            return List.of();
        }
        Map<Long, ProgramPerson> mine = new HashMap<>();
        Map<Long, List<Long>> doing = new HashMap<>();
        for (ProgramPerson row : programPersonRepository.findByProgramIdInOrderByIdAsc(
                programs.stream().map(Program::getId).toList())) {
            if (row.getPersonId().equals(person.getId())) {
                mine.put(row.getProgramId(), row);
            }
            if (row.isActive()) {
                doing.computeIfAbsent(row.getProgramId(), id -> new ArrayList<>()).add(row.getPersonId());
            }
        }
        Map<Long, List<ProgramDto.Entry>> entries = mine.isEmpty() ? Map.of()
                : entryRepository.findFor(mine.values().stream().map(ProgramPerson::getId).toList()).stream()
                        .collect(Collectors.groupingBy(ProgramEntry::getProgramPersonId,
                                Collectors.mapping(ProgramDto.Entry::from, Collectors.toList())));
        Map<Long, String> names = programs.stream().noneMatch(Program::isFamily) ? Map.of()
                : membershipRepository.findPersonNamesByUser(access.accountId()).stream()
                        .collect(Collectors.toMap(MemberPersonName::userId, MemberPersonName::personName, (a, b) -> a));
        List<Long> programIds = programs.stream().map(Program::getId).toList();
        Map<Long, List<ProgramStepTarget>> own = programTargets.of(person.getId(), programIds);
        Map<Long, Map<Long, PlanTarget>> plans = programTargets.plansOf(programIds);
        List<Long> sourceIds = programs.stream().map(Program::getSourceProgramId).filter(Objects::nonNull).distinct().toList();
        Map<Long, Program> sources = sourceIds.isEmpty() ? Map.of()
                : programRepository.findSharedByIdIn(sourceIds).stream()
                        .collect(Collectors.toMap(Program::getId, source -> source));
        Map<Long, CoverDto> photos = covers.ofPrograms(programIds);
        boolean addsCovers = covers.mayAdd(access.userId());
        return programs.stream().map(program -> {
            ProgramPerson row = mine.get(program.getId());
            Long maker = program.isFamily() ? program.getCreatedByUserId() : null;
            Program source = program.getSourceProgramId() == null ? null : sources.get(program.getSourceProgramId());
            boolean editable = personService.mayWrite(person, access) && mayChange(access, program);
            // Read from the names already here: asking whose it is would be a query for each Family program.
            // Nor one with a trainer's routine in it: the link is refused (ProgramShareService#share). A link it has stays
            // within reach.
            boolean canShare = editable && (program.getShareCode() != null || program.getWorkouts().stream()
                    .allMatch(w -> w.getRoutine().getAssignedByUserId() == null)) && !program.getPerson().getAccount().isSharingOff() && (maker != null && names.containsKey(maker)
                    ? access.selfPersonId() != null && maker.equals(access.userId())
                    : access.isSelf(program.getPerson().getId()));
            return new ProgramDto(program.getId(), program.getName(), program.getNote(), program.getTimesAround(),
                    program.isFamily(), maker == null ? null : names.get(maker),
                    maker != null && maker.equals(access.userId()),
                    editable, program.getVersion(),
                    program.getWorkouts().stream().map(w -> ProgramDto.Workout.from(w, own.get(w.getId()),
                            ProgramTargets.asSteps(plans.get(w.getId())))).toList(),
                    row == null ? null : new ProgramDto.Mine(row.getStartedAt(), row.getEndedAt(),
                            row.getTrainingDays(), entries.getOrDefault(row.getId(), List.of())),
                    access.membersSeeEveryone() ? doing.getOrDefault(program.getId(), List.of()) : List.of(),
                    canShare, canShare ? program.getShareCode() : null, program.getSourceName(),
                    source == null ? null : source.getShareCode(),
                    // Whether the link works is asked only of one that is behind, as for a routine.
                    editable && source != null && program.isBehind(source.getVersion()) && isLive(source),
                    ProgramDto.weeksOf(program), photos.get(program.getId()), canShare && addsCovers,
                    access.membersSeeEveryone() ? null : program.getSourceProgramId(),
                    access.membersSeeEveryone() ? null : program.getSourceVersion());
        }).toList();
    }

    // ── Making and changing one ────────────────────────────────────────────────────────────────

    @Transactional
    public ProgramDto create(AccountAccess access, Long personId, ProgramRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        requireAllowed(access);
        quotaService.requireProgramCapacity(access.accountId(), person.getId(),
                programRepository.countByPerson_Id(person.getId()));
        Program program = new Program(person, request.name().trim(), access.userId(), clock.instant());
        // Its routines live in it, so it has to be there first.
        programRepository.saveAndFlush(program);
        ProgramRoutines.Taken taken = takeIn(access, person, program, request);
        List<ProgramWorkout> rows = write(program, request, taken);
        programRepository.flush();
        writeTargets(person, program, request, taken, rows, Set.of());
        return single(access, person, program);
    }

    /** A workout of a program being made whole: its week, and what its routine is to be made from. */
    record NewWorkout<R>(int week, R routine, Long sourceWorkoutId) {
    }

    /**
     * Saves a program together with the routines that live in it, all or nothing. {@code make} saves one
     * routine inside the program it is given, from whatever the caller has for it, and is asked once for
     * each different one, however many workouts use it. The caller has checked the person.
     */
    <R> Program createWithRoutines(AccountAccess access, Program program, List<NewWorkout<R>> workouts,
                                   BiFunction<Program, R, Routine> make) {
        requireAllowed(access);
        Long personId = program.getPerson().getId();
        quotaService.requireProgramCapacity(access.accountId(), personId, programRepository.countByPerson_Id(personId));
        // Its routines name it, so it has to be there first.
        programRepository.saveAndFlush(program);
        // Every routine before the first workout: saving a routine would also save the workouts added so far, which
        // are then written again once they are in their places.
        Map<R, Routine> made = new HashMap<>();
        for (NewWorkout<R> row : workouts) {
            if (!made.containsKey(row.routine())) {
                made.put(row.routine(), make.apply(program, row.routine()));
            }
        }
        for (NewWorkout<R> row : workouts) {
            program.getWorkouts().add(new ProgramWorkout(program, made.get(row.routine()), row.sourceWorkoutId()));
            program.getWorkouts().getLast().moveTo(row.week(), program.getWorkouts().size() - 1);
        }
        arrange(program);
        return programRepository.saveAndFlush(program);
    }

    /**
     * Weeks run 1, 2, 3 with none missing, and places 0, 1, 2 in each: a week left with no workouts is gone, and
     * its name and note with it.
     */
    static void arrange(Program program) {
        List<ProgramWorkout> workouts = program.getWorkouts();
        workouts.sort(Comparator.comparingInt(ProgramWorkout::getWeek).thenComparingInt(ProgramWorkout::getPosition));
        List<Integer> weeks = workouts.stream().map(ProgramWorkout::getWeek).distinct().toList();
        Map<Integer, Integer> placed = new HashMap<>();
        for (ProgramWorkout workout : workouts) {
            int week = weeks.indexOf(workout.getWeek()) + 1;
            workout.moveTo(week, placed.merge(week, 1, Integer::sum) - 1);
        }
        Map<Integer, ProgramWeek> named = new HashMap<>();
        program.getWeeks().forEach((week, text) -> {
            if (weeks.contains(week) && !text.isEmpty()) {
                named.put(weeks.indexOf(week) + 1, text);
            }
        });
        program.setWeeks(named);
    }

    @Transactional
    public ProgramDto update(AccountAccess access, Long personId, Long programId, ProgramRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = requireVisible(access, person, programId);
        requireMayChange(access, program, "Only whoever manages this family program can change it.");
        requireNobodyDoing(access, program, "change the program");
        Set<Long> workoutsBefore = workoutIds(program);
        ProgramRoutines.Taken taken = takeIn(access, person, program, request);
        // The same routine by another id is no change.
        nameOwn(program, taken);
        String before = contentOf(program);
        List<ProgramWorkout> rows = write(program, request, taken);
        boolean contentChanged = taken.edited() || !before.equals(contentOf(program));
        if (contentChanged) {
            program.markContentChanged();
        }
        saveChanged(access, program, workoutsBefore);
        if (writeTargets(person, program, request, taken, rows, workoutsBefore) && !contentChanged) {
            program.markPlanChanged();
        }
        return single(access, person, program);
    }

    /** After any change to what a program holds. {@code workoutsBefore}: {@link #workoutIds} from before it. */
    void saveChanged(AccountAccess access, Program program, Set<Long> workoutsBefore) {
        // Not a save: that would put copies of the workouts added here in the program, and leave these with no ids.
        programRepository.flush();
        if (program.isFamily()) {
            programRoutines.shareWithFamily(access, routinesOf(program));
        }
        programRoutines.deleteUnused(access, program.getId(), routinesOf(program));
        passOver(program, workoutsBefore);
    }

    /** Nobody may be in the middle of one of its routines: {@link RoutinesInUse}. */
    void requireNobodyDoing(AccountAccess access, Program program, String todo) {
        inUse.requireNobodyDoing(access, routinesOf(program).stream().map(Routine::getId).toList(), todo);
    }

    static Set<Long> workoutIds(Program program) {
        return program.getWorkouts().stream().map(ProgramWorkout::getId).collect(Collectors.toSet());
    }

    // A workout put in behind where somebody has got to was never theirs to do, so for them it is skipped:
    // without this it would be the first one not done, and send them back weeks. They can still do it.
    private void passOver(Program program, Set<Long> before) {
        List<ProgramWorkout> workouts = program.getWorkouts();
        if (workouts.stream().allMatch(workout -> before.contains(workout.getId()))) {
            return;
        }
        List<ProgramPerson> people = programPersonRepository.findByProgramIdInOrderByIdAsc(List.of(program.getId()));
        if (people.isEmpty()) {
            return;
        }
        Map<Long, List<ProgramEntry>> entries = entryRepository.findFor(people.stream().map(ProgramPerson::getId).toList())
                .stream().collect(Collectors.groupingBy(ProgramEntry::getProgramPersonId));
        Instant now = clock.instant();
        entries.forEach((personRow, did) -> {
            for (ProgramPlace.Behind behind : ProgramPlace.behind(workouts, did, before)) {
                entryRepository.addOnce(personRow, UUID.randomUUID().toString(), ProgramEntry.SKIPPED, behind.lap(), null,
                        behind.workout().getId(), shortened(behind.workout().getRoutine().getName()), now, now);
            }
        });
    }

    /** With its own routines and what everyone did in it. Their workouts, sets and records stay. */
    @Transactional
    public void delete(AccountAccess access, Long personId, Long programId) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = requireVisible(access, person, programId);
        requireMayChange(access, program, "Only whoever manages this family program can delete it.");
        requireNobodyDoing(access, program, "delete the program");
        programRepository.deleteWorkouts(program.getId());
        programRoutines.deleteAllOf(access, program.getId());
        programRepository.deleteProgram(program.getId());
    }

    private ProgramRoutines.Taken takeIn(AccountAccess access, Person person, Program program, ProgramRequest request) {
        Map<Long, RoutineRequest> edits = new HashMap<>();
        Map<Long, Long> again = new HashMap<>(); // a further copy of a routine, by the name the save gave it
        if (request.routines() != null) {
            request.routines().forEach(routine -> {
                edits.putIfAbsent(routine.name(), routine.changes());
                if (routine.namedAs() != null) {
                    again.putIfAbsent(routine.namedAs(), routine.routineId());
                }
            });
        }
        Set<Long> named = request.workouts().stream().map(ProgramRequest.Workout::routineId).collect(Collectors.toSet());
        Map<Long, Routine> usable = programRoutines.requireUsable(access, person, program.getId(), request.copyOf(),
                named.stream().map(id -> again.getOrDefault(id, id)).collect(Collectors.toSet()));
        Map<Long, Routine> asked = named.stream().collect(Collectors.toMap(id -> id, id -> usable.get(again.getOrDefault(id, id))));
        Map<Long, Routine> copied = new HashMap<>();
        for (ProgramRequest.Workout row : request.workouts()) {
            program.getWorkouts().stream().filter(workout -> workout.getId().equals(row.id())).map(ProgramWorkout::getRoutine)
                    .filter(routine -> routine.isProgramsCopy() && routine.getSourceRoutineId().equals(row.routineId()))
                    .forEach(routine -> copied.put(row.routineId(), routine));
        }
        return programRoutines.takeIn(access, person, program.getPerson(), program.getId(), program.isFamily(), asked,
                copied, edits, routinesOf(program).stream().map(Routine::getId).collect(Collectors.toSet()));
    }

    // A program from before it had its own copies names routines on the Routines list: from here on, its copies.
    private static void nameOwn(Program program, ProgramRoutines.Taken taken) {
        program.getWorkouts().stream().filter(workout -> taken.of(workout.getRoutine().getId()) != null)
                .forEach(workout -> workout.setRoutine(taken.of(workout.getRoutine().getId())));
    }

    // The rows keep their workouts by id, whatever week or place they move to, so what people did stays
    // with them (RoutineService#keepSteps does the same for a routine's steps).
    //
    // Answers each of the request's rows as the workout it is now, in the request's order.
    private List<ProgramWorkout> write(Program program, ProgramRequest request, ProgramRoutines.Taken taken) {
        program.setName(request.name().trim());
        program.setNote(request.note());
        program.setTimesAround(request.timesAround());

        Map<Long, ProgramWorkout> unclaimed = program.getWorkouts().stream()
                .collect(Collectors.toMap(ProgramWorkout::getId, workout -> workout));
        List<ProgramWorkout> added = new ArrayList<>();
        List<ProgramWorkout> rows = new ArrayList<>();
        int place = 0;
        for (ProgramRequest.Workout row : request.workouts()) {
            Routine routine = taken.of(row.routineId());
            ProgramWorkout workout = row.id() == null ? null : unclaimed.remove(row.id());
            if (workout == null) {
                workout = new ProgramWorkout(program, routine, null);
                added.add(workout);
            }
            workout.setRoutine(routine);
            workout.moveTo(row.week(), place++);
            rows.add(workout);
        }
        program.getWorkouts().removeAll(unclaimed.values());
        program.getWorkouts().addAll(added);
        if (request.weeks() != null) {
            Map<Integer, ProgramWeek> sent = new HashMap<>();
            request.weeks().forEach(week -> sent.putIfAbsent(week.week(), ProgramWeek.of(week.name(), week.note())));
            program.setWeeks(sent);
        }
        arrange(program);
        return rows;
    }

    // This person's own numbers for each workout that says any (V223), once the workouts have their ids. What they
    // aim for is the plan's (V227) wherever they are the one planning, by RoutineService#update's rules. Whether the
    // plan changed.
    private boolean writeTargets(Person person, Program program, ProgramRequest request, ProgramRoutines.Taken taken,
                                 List<ProgramWorkout> rows, Set<Long> workoutsBefore) {
        Map<Long, Map<Long, PlanTarget>> before = programTargets.setsAndReps(person.getId(), program.getId());
        Map<Long, List<ProgramStepTarget>> sent = new HashMap<>();
        Map<Long, Set<Long>> steps = new HashMap<>();
        for (int i = 0; i < rows.size(); i++) {
            ProgramRequest.Workout row = request.workouts().get(i);
            if (row.targets() != null) {
                List<ProgramStepTarget> targets = row.targets().stream()
                        .map(target -> target.at(taken.step(row.routineId(), target.stepId()))).toList();
                sent.put(rows.get(i).getId(), targets);
                steps.put(rows.get(i).getId(), targets.isEmpty() ? Set.of() : rows.get(i).getRoutine().getExercises().stream()
                        .map(RoutineExercise::getId).collect(Collectors.toSet()));
            }
        }
        programTargets.write(person.getId(), program.getId(), sent, steps);

        Map<Long, Map<Long, PlanTarget>> now = programTargets.setsAndReps(person.getId(), program.getId());
        Map<Long, Map<Long, PlanTarget>> held = programTargets.plansOf(List.of(program.getId()));
        boolean plans = makerOf(program).getId().equals(person.getId());
        boolean plansCopied = plans && (program.isFamily() || program.getShareCode() != null);
        Map<Long, Map<Long, PlanTarget>> next = new HashMap<>();
        for (int i = 0; i < rows.size(); i++) {
            ProgramWorkout workout = rows.get(i);
            Long id = workout.getId();
            boolean isNew = !workoutsBefore.contains(id);
            if (!isNew && !(workout.getSourceWorkoutId() == null ? plans : plansCopied)) {
                continue;
            }
            Map<Long, PlanTarget> copied = isNew ? copied(request.workouts().get(i), taken) : held.getOrDefault(id, Map.of());
            Map<Long, PlanTarget> planned = new LinkedHashMap<>();
            for (RoutineExercise step : workout.getRoutine().getExercises()) {
                PlanTarget plan = PlanTarget.after(copied.get(step.getId()), before.getOrDefault(id, Map.of()).get(step.getId()),
                        now.getOrDefault(id, Map.of()).get(step.getId()));
                if (plan != null) {
                    planned.put(step.getId(), plan);
                }
            }
            next.put(id, planned);
        }
        programTargets.writePlan(program.getId(), next);
        return next.entrySet().stream().anyMatch(workout -> !workout.getValue().equals(held.getOrDefault(workout.getKey(), Map.of())));
    }

    // A workout that is a copy of another in the same program brings the plan's numbers with it.
    private static Map<Long, PlanTarget> copied(ProgramRequest.Workout row, ProgramRoutines.Taken taken) {
        Map<Long, PlanTarget> plan = new HashMap<>();
        for (ProgramTargets.PlanStep step : row.plan() == null ? List.<ProgramTargets.PlanStep>of() : row.plan()) {
            if (step.plan() != null) {
                plan.putIfAbsent(taken.step(row.routineId(), step.stepId()), step.plan());
            }
        }
        return plan;
    }

    /** What a copy of this program carries, as one comparable string (RoutineService#contentOf). */
    static String contentOf(Program program) {
        StringBuilder out = new StringBuilder().append(program.getName()).append('|').append(program.getNote())
                .append('|').append(program.getTimesAround());
        for (ProgramWorkout workout : program.getWorkouts()) {
            out.append('|').append(workout.getId()).append(':').append(workout.getWeek()).append(':')
                    .append(workout.getRoutine().getId());
        }
        // A week's name and note, never anybody's own numbers. The plan's change its version by themselves (#update).
        new TreeMap<>(program.getWeeks()).forEach((week, text) ->
                out.append("|w").append(week).append(':').append(text.name()).append(':').append(text.note()));
        return out.toString();
    }

    private static Set<Routine> routinesOf(Program program) {
        return program.getWorkouts().stream().map(ProgramWorkout::getRoutine)
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    // ── Doing one ──────────────────────────────────────────────────────────────────────────────

    /**
     * Starts the program for these people, or brings them back to it. A second person makes it, and the
     * routines in it, Family. Whatever program each was doing stops, keeping its place.
     */
    @Transactional
    public ProgramDto start(AccountAccess access, Long personId, Long programId, StartProgramRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        requireAllowed(access);
        Program program = requireVisible(access, person, programId);
        List<Person> starting = request.personIds() == null || request.personIds().isEmpty()
                ? List.of(person)
                : new LinkedHashSet<>(request.personIds()).stream()
                        .map(id -> personService.requireWritablePerson(id, access)).toList();
        if (!program.isFamily() && starting.stream().anyMatch(p -> !p.getId().equals(program.getPerson().getId()))) {
            shareWithFamily(access, person, program);
        }
        Instant now = clock.instant();
        for (Person each : starting) {
            programPersonRepository.stopOthers(each.getId(), program.getId(), now);
            ProgramPerson row = programPersonRepository.findByProgramIdAndPersonId(program.getId(), each.getId())
                    .orElseGet(() -> new ProgramPerson(program.getId(), each.getId(), now));
            boolean isNew = row.getId() == null;
            // Ticked along with whoever is starting it, though they are in it already: their place stays.
            if (!isNew && row.isActive() && !each.getId().equals(person.getId())) {
                continue;
            }
            row.comeBack(now);
            // Who stopped it partway was promised their place, whoever starts it for them again. Their days stay too,
            // unless some were picked.
            boolean goesOn = !isNew && request.carriesOn(each.getId());
            if (!goesOn || request.trainingDays() != null) {
                row.setTrainingDays(request.trainingDays());
            }
            programPersonRepository.saveAndFlush(row);
            StartProgramRequest.StartAt at = request.startAt();
            // Starting at the beginning for the first time needs saying nowhere.
            if (at != null && !goesOn && !(isNew && at.lap() == 1 && at.week() == 1)) {
                entryRepository.addOnce(row.getId(), UUID.randomUUID().toString(), ProgramEntry.GO_TO, at.lap(),
                        at.week(), null, null, now, now);
            }
        }
        return single(access, person, program);
    }

    private void shareWithFamily(AccountAccess access, Person person, Program program) {
        if (!access.membersSeeEveryone()) {
            throw new ConflictException("People here can't see each other's training, so a program can't be shared between them.");
        }
        requireMayChange(access, program, "Only whoever manages this program can share it with the family.");
        // Its own copies, never what is on somebody's Routines list: that would put them on everybody's.
        Set<Routine> routines = routinesOf(program);
        nameOwn(program, programRoutines.takeIn(access, person, program.getPerson(), program.getId(), false,
                routines.stream().collect(Collectors.toMap(Routine::getId, routine -> routine)),
                Map.of(), Map.of(), routines.stream().map(Routine::getId).collect(Collectors.toSet())));
        programRoutines.shareWithFamily(access, routinesOf(program));
        program.shareWithFamily(programRoutines.primaryPersonOf(program.getPerson()));
        programRepository.saveAndFlush(program);
    }

    @Transactional
    public ProgramDto setTrainingDays(AccountAccess access, Long personId, Long programId, Integer days) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = requireVisible(access, person, programId);
        programPersonRepository.findByProgramIdAndPersonId(program.getId(), person.getId())
                .orElseThrow(() -> new NotFoundException("Start this program first."))
                .setTrainingDays(days);
        return single(access, person, program);
    }

    /** Stopping twice, or a program never started, changes nothing. */
    @Transactional
    public ProgramDto stop(AccountAccess access, Long personId, Long programId) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = requireVisible(access, person, programId);
        programPersonRepository.findByProgramIdAndPersonId(program.getId(), person.getId())
                .ifPresent(row -> row.stop(clock.instant()));
        return single(access, person, program);
    }

    /**
     * Something this person did in the program: finished a workout, skipped one, took that back, or went to
     * another week. Queued offline, so it refuses only what could never be right. A program deleted since,
     * one they never started and an entry already here are all quietly nothing.
     */
    @Transactional
    public void record(AccountAccess access, Long personId, Long programId, ProgramEntryRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        String key = request.key() == null ? "" : request.key().trim();
        if (key.isEmpty() || key.length() > KEY_MAX || request.kind() == null || !KINDS.contains(request.kind())) {
            throw new IllegalArgumentException("That isn't something that can be saved in a program.");
        }
        boolean goTo = ProgramEntry.GO_TO.equals(request.kind());
        if (goTo ? request.week() == null : request.workoutId() == null) {
            throw new IllegalArgumentException("That isn't something that can be saved in a program.");
        }
        // By program and person alone, not requireVisible: what they did in a program they can no longer
        // open is still theirs, and the row is only there if they started it.
        programPersonRepository.findByProgramIdAndPersonId(programId, person.getId()).ifPresent(row -> {
            Instant now = clock.instant();
            Instant at = request.happenedAt() == null || request.happenedAt().isAfter(now) ? now : request.happenedAt();
            entryRepository.addOnce(row.getId(), key, request.kind(),
                    Math.max(1, request.lap() == null ? 1 : request.lap()),
                    goTo ? Math.max(1, request.week()) : null, goTo ? null : request.workoutId(),
                    goTo ? null : shortened(request.routineName()), at, now);
        });
    }

    private static String shortened(String name) {
        if (name == null || name.isBlank()) {
            return null;
        }
        String trimmed = name.trim();
        return trimmed.length() > Program.NAME_MAX ? trimmed.substring(0, Program.NAME_MAX) : trimmed;
    }

    // ── Who may ────────────────────────────────────────────────────────────────────────────────

    Program requireVisible(AccountAccess access, Person person, Long programId) {
        return programRepository.findVisibleTo(programId, person.getId(), access.accountId(), access.membersSeeEveryone())
                .orElseThrow(() -> new NotFoundException("We couldn't find that program."));
    }

    /** Whether a program's link is live: it has one, and whoever shared it can use Huddle. */
    boolean isLive(Program program) {
        return program.getShareCode() != null && programRoutines.canUseHuddle(makerOf(program));
    }

    Person makerOf(Program program) {
        return programRoutines.makerOf(program.getPerson(), program.isFamily(), program.getCreatedByUserId());
    }

    /** RoutineService#mayChange, for a program. */
    boolean mayChange(AccountAccess access, Program program) {
        return !program.isFamily()
                || access.mayEditSharedResource(program.getCreatedByUserId())
                || personService.mayWrite(program.getPerson(), access);
    }

    private void requireMayChange(AccountAccess access, Program program, String refusal) {
        if (!mayChange(access, program)) {
            throw new ForbiddenException(refusal);
        }
    }

    // Released, so every household passes; un-releasing it (EarlyAccessFeature) is the kill switch. Making one and adding
    // a shared one are what it gates; a program already there keeps working whatever the household now has.
    private void requireAllowed(AccountAccess access) {
        Account account = accountRepository.findById(access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that household."));
        if (!account.hasEarlyAccess(EarlyAccessFeature.PROGRAMS)) {
            throw new ConflictException("Programs aren't switched on for this household yet.");
        }
    }
}
