package com.worktrac.backend.program;

import com.worktrac.backend.account.SharingSwitchService;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.explore.Creator;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.program.ProgramService.NewWorkout;
import com.worktrac.backend.routine.PlanTarget;
import com.worktrac.backend.routine.ProgramRoutines;
import com.worktrac.backend.routine.ProgramTargets;
import com.worktrac.backend.routine.Routine;
import com.worktrac.backend.routine.RoutineExercise;
import com.worktrac.backend.routine.ShareCodes;
import com.worktrac.backend.routine.ShareLinkDto;
import com.worktrac.backend.routine.SharedByName;
import com.worktrac.backend.routine.SharedRoutineDto;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.BiFunction;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sharing a program by link, and Add. A program is shared by the rules a routine is
 * ({@code RoutineShareService}): the same codes, the same 404 for every link that isn't live, a new code after
 * Stop sharing, and one copy however often Add is pressed.
 *
 * <p>Its link carries its routines with it, so none of them needs a link of its own. Add copies each into
 * the program, where it lives ({@code routines.program_id}): ten workouts don't fill anybody's Routines list.
 */
@Service
public class ProgramShareService {

    private final ProgramRepository programRepository;
    private final ProgramService programService;
    private final ProgramRoutines programRoutines;
    private final ProgramTargets programTargets;
    private final PersonService personService;
    private final Covers covers;
    private final Clock clock;
    @PersistenceContext
    private EntityManager entityManager;

    public ProgramShareService(ProgramRepository programRepository, ProgramService programService,
                               ProgramRoutines programRoutines, ProgramTargets programTargets,
                               PersonService personService, Covers covers, Clock clock) {
        this.programTargets = programTargets;
        this.programRepository = programRepository;
        this.programService = programService;
        this.programRoutines = programRoutines;
        this.personService = personService;
        this.covers = covers;
        this.clock = clock;
    }

    // ── Share and Stop sharing ─────────────────────────────────────────────────────────────────

    /** Shares the program, or answers with its link when it is already shared. */
    @Transactional
    public ShareLinkDto share(AccountAccess access, Long personId, Long programId) {
        Program program = requireOwn(access, personId, programId);
        // A trainer's routine is the trainer's to share (RoutineService#mayShare), and the link would.
        program.getWorkouts().stream().map(ProgramWorkout::getRoutine)
                .filter(routine -> routine.getAssignedByUserId() != null).findFirst().ifPresent(routine -> {
                    throw new ConflictException(String.format(
                            "\"%s\" was given to you by your trainer, so a program with it in can't be shared.", routine.getName()));
                });
        String code = claimCode(program);
        return new ShareLinkDto(code, programRoutines.linkTo("/p/" + code), true);
    }

    /** Turns the link off. A program not shared stays not shared. One on Explore leaves it. */
    @Transactional
    public void stopSharing(AccountAccess access, Long personId, Long programId) {
        requireOwn(access, personId, programId).stopSharing();
    }

    /** For the admin Explore page's switch, which has checked the program is the creator login's. */
    @Transactional
    public void shareForExplore(Program program) {
        claimCode(program);
    }

    // RoutineShareService#claimCode, which says why the entity is read again.
    private String claimCode(Program program) {
        if (program.getShareCode() == null) {
            programRoutines.readyPlans(program.getWorkouts().stream().map(ProgramWorkout::getRoutine).distinct().toList());
            programRepository.claimShareCode(program.getId(), freshCode(), clock.instant());
            entityManager.refresh(program);
        }
        return program.getShareCode();
    }

    private String freshCode() {
        String code = ShareCodes.next();
        while (programRepository.existsByShareCode(code)) {
            code = ShareCodes.next();
        }
        return code;
    }

    /** The program, if it is this login's own to share, and to put a cover on ({@code CoverService}). */
    public Program requireOwn(AccountAccess access, Long personId, Long programId) {
        Person person = personService.requireWritablePerson(personId, access);
        Program program = programService.requireVisible(access, person, programId);
        if (person.getAccount().isSharingOff()) {
            throw new ForbiddenException(SharingSwitchService.SWITCHED_OFF);
        }
        if (!access.isSelf(programService.makerOf(program).getId()) || !programService.mayChange(access, program)) {
            throw new ForbiddenException("Only your own programs can be shared.");
        }
        return program;
    }

    public boolean isLive(Program program) {
        return programService.isLive(program);
    }

    // ── The public page ────────────────────────────────────────────────────────────────────────

    /** The program behind a live link, as anyone sees it. */
    @Transactional(readOnly = true)
    public SharedProgramDto view(String code) {
        Program program = requireLive(code);
        return toShared(program, programRoutines.creatorOf(program.getCreatedByUserId()));
    }

    Program requireLive(String code) {
        return Optional.of(code).filter(ShareCodes::looksValid)
                .flatMap(programRepository::findByShareCode)
                .filter(this::isLive)
                .orElseThrow(() -> new NotFoundException("This link isn't active."));
    }

    public SharedProgramDto toShared(Program program, Optional<Creator> creator) {
        List<Long> ids = program.getWorkouts().stream().map(workout -> workout.getRoutine().getId()).distinct().toList();
        String sharedBy = sharedBy(program, creator);
        Map<Long, SharedRoutineDto> routines = programRoutines.asShared(ids, sharedBy, creator);
        Map<Long, Map<Long, PlanTarget>> plans = programTargets.plansOf(List.of(program.getId()));
        return new SharedProgramDto(program.getShareCode(), program.getName(), program.getNote(), program.getTimesAround(),
                sharedBy,
                creator.map(c -> new SharedRoutineDto.Creator(c.getKey(), c.getDisplayName(), c.getPhotoFocus())).orElse(null),
                program.getWorkouts().stream()
                        .map(workout -> new SharedProgramDto.Workout(workout.getWeek(), ids.indexOf(workout.getRoutine().getId()),
                                asSteps(workout.getRoutine(), plans.get(workout.getId()))))
                        .toList(),
                ids.stream().map(routines::get).toList(), ProgramDto.weeksOf(program),
                covers.ofSharedProgram(program.getId(), creator));
    }

    private static List<SharedProgramDto.Step> asSteps(Routine routine, Map<Long, PlanTarget> plan) {
        if (plan == null) {
            return null;
        }
        List<Long> places = routine.getExercises().stream().map(RoutineExercise::getId).toList();
        return plan.entrySet().stream().map(step -> new SharedProgramDto.Step(places.indexOf(step.getKey()),
                step.getValue().setCount(), step.getValue().sets())).toList();
    }

    private String sharedBy(Program program, Optional<Creator> creator) {
        return creator.map(Creator::getDisplayName)
                .orElseGet(() -> SharedByName.of(programService.makerOf(program).getName()));
    }

    // ── Add ────────────────────────────────────────────────────────────────────────────────────

    /** The person's own copy, not started. Their own program, or one they have added before, is opened instead. */
    @Transactional
    public AddSharedProgramResult add(AccountAccess access, String code, Long personId) {
        Program source = requireLive(code);
        Person person = personService.requireWritablePerson(personId, access);
        Optional<Program> had = programRepository.findVisibleTo(source.getId(), person.getId(), access.accountId(),
                        access.membersSeeEveryone())
                .or(() -> programRepository.findCopiesSeenBy(person.getId(), access.accountId(), access.membersSeeEveryone(),
                        source.getId()).stream().findFirst());
        if (had.isPresent()) {
            return new AddSharedProgramResult(programService.single(access, person, had.get()), true);
        }

        String label = sharedBy(source, programRoutines.creatorOf(source.getCreatedByUserId()));
        ProgramRoutines.Copier copier = programRoutines.copier(access, label);
        Program made = copy(access, source, person, label, (program, routine) -> copier.copyInto(program.getId(), person, routine));
        covers.takeForProgram(source.getId(), source.getCreatedByUserId(), made.getId(), made.getCreatedByUserId());
        return new AddSharedProgramResult(programService.single(access, person, made), false);
    }

    /**
     * A program of this person's own made from another, with the plan's sets and reps and nobody's weights. {@code label}
     * is who it is from, and {@code make} one of its routines. The caller has checked the person and the program.
     */
    Program copy(AccountAccess access, Program source, Person person, String label, BiFunction<Program, Routine, Routine> make) {
        Program copy = new Program(person, source.getName(), access.userId(), clock.instant());
        copy.setNote(source.getNote());
        copy.setTimesAround(source.getTimesAround());
        copy.setWeeks(source.getWeeks());
        copy.markCopiedFrom(source, label);
        List<NewWorkout<Routine>> workouts = new ArrayList<>();
        for (ProgramWorkout workout : source.getWorkouts()) {
            workouts.add(new NewWorkout<>(workout.getWeek(), workout.getRoutine(), workout.getId()));
        }
        programRoutines.loadWhole(source.getWorkouts().stream().map(workout -> workout.getRoutine().getId()).toList());
        Program made = programService.createWithRoutines(access, copy, workouts, make);
        programTargets.writePlan(made.getId(), ProgramPlans.taken(made, source, programTargets.plansOf(List.of(source.getId()))));
        return made;
    }
}
