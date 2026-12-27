package com.worktrac.backend.program;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.account.EarlyAccessFeature;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MemberPersonName;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import com.worktrac.backend.routine.ProgramRoutines;
import com.worktrac.backend.routine.ProgramStepTarget;
import com.worktrac.backend.routine.ProgramTargets;
import com.worktrac.backend.routine.Routine;
import com.worktrac.backend.routine.RoutineExercise;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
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
 * Steps, targets, the timed player, runs and reports are the routine's own. A program only names it, and
 * {@link ProgramRoutines} is the one way from here to routines.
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
    private final Clock clock;

    public ProgramService(ProgramRepository programRepository, ProgramPersonRepository programPersonRepository,
                          ProgramEntryRepository entryRepository, ProgramRoutines programRoutines,
                          ProgramTargets programTargets, PersonService personService, AccountRepository accountRepository,
                          AccountMembershipRepository membershipRepository, QuotaService quotaService, Clock clock) {
        this.programRepository = programRepository;
        this.programPersonRepository = programPersonRepository;
        this.entryRepository = entryRepository;
        this.programRoutines = programRoutines;
        this.programTargets = programTargets;
        this.personService = personService;
        this.accountRepository = accountRepository;
        this.membershipRepository = membershipRepository;
        this.quotaService = quotaService;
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

    private ProgramDto single(AccountAccess access, Person person, Program program) {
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
        Map<Long, ProgramTargets.Planned> planned = programTargets.of(person.getId(),
                programs.stream().map(Program::getId).toList());
        return programs.stream().map(program -> {
            ProgramPerson row = mine.get(program.getId());
            Long maker = program.isFamily() ? program.getCreatedByUserId() : null;
            return new ProgramDto(program.getId(), program.getName(), program.getNote(), program.getTimesAround(),
                    program.isFamily(), maker == null ? null : names.get(maker),
                    maker != null && maker.equals(access.userId()),
                    personService.mayWrite(person, access) && mayChange(access, program), program.getVersion(),
                    program.getWorkouts().stream().map(w -> ProgramDto.Workout.from(w, planned.get(w.getId()))).toList(),
                    row == null ? null : new ProgramDto.Mine(row.getStartedAt(), row.getEndedAt(),
                            row.getTrainingDays(), entries.getOrDefault(row.getId(), List.of())),
                    access.membersSeeEveryone() ? doing.getOrDefault(program.getId(), List.of()) : List.of(),
                    new TreeMap<>(program.getWeeks()).entrySet().stream()
                            .map(week -> new ProgramDto.Week(week.getKey(), week.getValue().name(), week.getValue().note()))
                            .toList());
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
        List<ProgramWorkout> rows = write(access, person, program, request);
        programRepository.saveAndFlush(program);
        writeTargets(person, program, request, rows);
        return single(access, person, program);
    }

    @Transactional
    public ProgramDto update(AccountAccess access, Long personId, Long programId, ProgramRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = requireVisible(access, person, programId);
        requireMayChange(access, program, "Only whoever manages this family program can change it.");
        String before = contentOf(program);
        List<ProgramWorkout> rows = write(access, person, program, request);
        if (!before.equals(contentOf(program))) {
            program.markContentChanged();
        }
        programRepository.saveAndFlush(program);
        writeTargets(person, program, request, rows);
        if (program.isFamily()) {
            programRoutines.shareWithFamily(access, routinesOf(program));
        }
        programRoutines.deleteUnused(program.getId(), routinesOf(program));
        return single(access, person, program);
    }

    /** With its own routines and what everyone did in it. Their workouts, sets and records stay. */
    @Transactional
    public void delete(AccountAccess access, Long personId, Long programId) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = requireVisible(access, person, programId);
        requireMayChange(access, program, "Only whoever manages this family program can delete it.");
        programRepository.deleteWorkouts(program.getId());
        programRoutines.deleteAllOf(program.getId());
        programRepository.deleteProgram(program.getId());
    }

    // The rows keep their workouts by id, whatever week or place they move to, so what people did stays
    // with them (RoutineService#keepSteps does the same for a routine's steps).
    //
    // Answers each of the request's rows as the workout it is now, in the request's order.
    private List<ProgramWorkout> write(AccountAccess access, Person person, Program program, ProgramRequest request) {
        program.setName(request.name().trim());
        program.setNote(request.note());
        program.setTimesAround(request.timesAround());

        Map<Long, Routine> routines = programRoutines.requireUsable(access, person, program.getId(),
                request.workouts().stream().map(ProgramRequest.Workout::routineId).collect(Collectors.toSet()));
        // Weeks run 1, 2, 3 with none missing, whatever was sent: a week left with no workouts is gone.
        List<Integer> weeks = List.copyOf(new TreeSet<>(
                request.workouts().stream().map(ProgramRequest.Workout::week).toList()));
        Map<Long, ProgramWorkout> unclaimed = program.getWorkouts().stream()
                .collect(Collectors.toMap(ProgramWorkout::getId, workout -> workout));
        Map<Integer, Integer> placed = new HashMap<>();
        List<ProgramWorkout> added = new ArrayList<>();
        List<ProgramWorkout> rows = new ArrayList<>();
        for (ProgramRequest.Workout row : request.workouts()) {
            Routine routine = routines.get(row.routineId());
            ProgramWorkout workout = row.id() == null ? null : unclaimed.remove(row.id());
            if (workout == null) {
                workout = new ProgramWorkout(program, routine);
                added.add(workout);
            }
            workout.setRoutine(routine);
            int week = weeks.indexOf(row.week()) + 1;
            workout.moveTo(week, placed.merge(week, 1, Integer::sum) - 1);
            rows.add(workout);
        }
        program.getWorkouts().removeAll(unclaimed.values());
        program.getWorkouts().addAll(added);
        program.getWorkouts().sort(Comparator.comparingInt(ProgramWorkout::getWeek)
                .thenComparingInt(ProgramWorkout::getPosition));

        Map<Integer, ProgramWeek> named = new TreeMap<>();
        if (request.weeks() == null) {
            program.getWeeks().forEach((week, text) -> {
                if (week <= weeks.size()) {
                    named.put(week, text);
                }
            });
        } else {
            for (ProgramRequest.Week sent : request.weeks()) {
                ProgramWeek week = ProgramWeek.of(sent.name(), sent.note());
                if (!week.isEmpty() && weeks.contains(sent.week())) {
                    named.putIfAbsent(weeks.indexOf(sent.week()) + 1, week);
                }
            }
        }
        program.setWeeks(named);
        return rows;
    }

    // This person's own numbers for each workout that says any (V223), once the workouts have their ids.
    private void writeTargets(Person person, Program program, ProgramRequest request, List<ProgramWorkout> rows) {
        Map<Long, List<ProgramStepTarget>> sent = new HashMap<>();
        Map<Long, Set<Long>> steps = new HashMap<>();
        for (int i = 0; i < rows.size(); i++) {
            List<ProgramStepTarget> targets = request.workouts().get(i).targets();
            if (targets != null) {
                sent.put(rows.get(i).getId(), targets);
                steps.put(rows.get(i).getId(), targets.isEmpty() ? Set.of() : rows.get(i).getRoutine().getExercises().stream()
                        .map(RoutineExercise::getId).collect(Collectors.toSet()));
            }
        }
        programTargets.write(person.getId(), program.getId(), sent, steps);
    }

    /** What a copy of this program carries, as one comparable string (RoutineService#contentOf). */
    private static String contentOf(Program program) {
        StringBuilder out = new StringBuilder().append(program.getName()).append('|').append(program.getNote())
                .append('|').append(program.getTimesAround());
        for (ProgramWorkout workout : program.getWorkouts()) {
            out.append('|').append(workout.getId()).append(':').append(workout.getWeek()).append(':')
                    .append(workout.getRoutine().getId());
        }
        // A week's name and note, never anybody's numbers: those are a person's, as a routine's targets are.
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
            shareWithFamily(access, program);
        }
        Instant now = clock.instant();
        for (Person each : starting) {
            programPersonRepository.stopOthers(each.getId(), program.getId(), now);
            ProgramPerson row = programPersonRepository.findByProgramIdAndPersonId(program.getId(), each.getId())
                    .orElseGet(() -> new ProgramPerson(program.getId(), each.getId(), now));
            boolean isNew = row.getId() == null;
            row.comeBack(now);
            row.setTrainingDays(request.trainingDays());
            programPersonRepository.saveAndFlush(row);
            StartProgramRequest.StartAt at = request.startAt();
            // Starting at the beginning for the first time needs saying nowhere.
            if (at != null && !(isNew && at.lap() == 1 && at.week() == 1)) {
                entryRepository.addOnce(row.getId(), UUID.randomUUID().toString(), ProgramEntry.GO_TO, at.lap(),
                        at.week(), null, null, now, now);
            }
        }
        return single(access, person, program);
    }

    private void shareWithFamily(AccountAccess access, Program program) {
        if (!access.membersSeeEveryone()) {
            throw new ConflictException("People here can't see each other's training, so a program can't be shared between them.");
        }
        requireMayChange(access, program, "Only whoever manages this program can share it with the family.");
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

    /** RoutineService#mayChange, for a program. */
    private boolean mayChange(AccountAccess access, Program program) {
        return !program.isFamily()
                || access.mayEditSharedResource(program.getCreatedByUserId())
                || personService.mayWrite(program.getPerson(), access);
    }

    private void requireMayChange(AccountAccess access, Program program, String refusal) {
        if (!mayChange(access, program)) {
            throw new ForbiddenException(refusal);
        }
    }

    // Before release, only households switched on from the admin portal. Making and starting are what it
    // gates; a program already there keeps working whatever the household now has.
    private void requireAllowed(AccountAccess access) {
        Account account = accountRepository.findById(access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that household."));
        if (!account.hasEarlyAccess(EarlyAccessFeature.PROGRAMS)) {
            throw new ConflictException("Programs aren't switched on for this household yet.");
        }
    }
}
