package com.worktrac.backend.routine;

import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseDto;
import com.worktrac.backend.exercise.ExerciseImageRepository;
import com.worktrac.backend.exercise.ExerciseMuscleResolver;
import com.worktrac.backend.exercise.ExerciseMuscles;
import com.worktrac.backend.exercise.ExerciseRepository;
import com.worktrac.backend.exercise.ExerciseRequest;
import com.worktrac.backend.exercise.ExerciseService;
import com.worktrac.backend.explore.Creator;
import com.worktrac.backend.explore.CreatorRepository;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sharing a routine by link, and Add (Duet loop 2, the hand-off's phase 2).
 *
 * <p><b>Who may share:</b> {@link RoutineService#mayShare} -- only a routine in the login's own list that
 * it may change and that no trainer assigned. Sharing again after Stop sharing makes a NEW code, so a
 * stopped link never comes back.
 *
 * <p><b>Whether a link is live:</b> {@link RoutineLinks}: it has the code, and whoever shared it can still use Huddle: a login
 * paused because its household lost member logins has its links off until the household is Plus
 * again, and a person whose login has gone has theirs off. A deleted routine takes its code with it.
 * Off, unknown, deleted and paused all answer the SAME 404, so nobody can tell a link that once
 * existed from one that never did.
 *
 * <p><b>Add</b> makes the person's own copy: the routine's name, type, rounds, sections, step settings
 * and step notes, and the plan's sets and reps where the link shows them. Never anyone's own targets, the Family switch or "assigned by". Each
 * exercise is the adder's: a library exercise is used as it is, and anyone's own exercise goes through
 * ExerciseService's create, which returns a same-named exercise this login can already see (scoped
 * like the catalogue, so a private Pro client never lands on another client's exercise) or creates
 * one with the name, measure, load type and muscles and nothing else -- none of the owner's notes,
 * setup fields or pictures. The copy remembers its source routine, version and steps for {@link RoutineUpdateService}.
 */
@Service
public class RoutineShareService {

    private final RoutineRepository routineRepository;
    private final RoutineService routineService;
    private final RoutineListOrder listOrder;
    private final PersonService personService;
    private final QuotaService quotaService;
    private final ExerciseService exerciseService;
    private final ExerciseRepository exerciseRepository;
    private final ExerciseMuscleResolver muscleResolver;
    private final ExerciseImageRepository imageRepository;
    private final CreatorRepository creatorRepository;
    private final RoutineLinks links;
    private final RoutineTags tags;
    private final Covers covers;
    private final Clock clock;

    public RoutineShareService(RoutineRepository routineRepository, RoutineService routineService,
                               RoutineListOrder listOrder, PersonService personService, QuotaService quotaService,
                               ExerciseService exerciseService, ExerciseRepository exerciseRepository,
                               ExerciseMuscleResolver muscleResolver, ExerciseImageRepository imageRepository,
                               CreatorRepository creatorRepository, RoutineLinks links, RoutineTags tags, Covers covers, Clock clock) {
        this.routineRepository = routineRepository;
        this.routineService = routineService;
        this.listOrder = listOrder;
        this.personService = personService;
        this.quotaService = quotaService;
        this.exerciseService = exerciseService;
        this.exerciseRepository = exerciseRepository;
        this.muscleResolver = muscleResolver;
        this.imageRepository = imageRepository;
        this.creatorRepository = creatorRepository;
        this.links = links;
        this.tags = tags;
        this.covers = covers;
        this.clock = clock;
    }

    // ── Share and Stop sharing ─────────────────────────────────────────────────────────────────

    /**
     * Shares the routine, or answers with its link when it is already shared.
     *
     * @param targets whether a new link shows the plan's sets and reps (V226): the sheet it was asked for from said
     *                so. One already there stays as it was sent.
     */
    @Transactional
    public ShareLinkDto share(AccountAccess access, Long personId, Long routineId, boolean targets) {
        Routine routine = requireOwn(access, personId, routineId);
        String code = claimCode(routine, targets);
        return new ShareLinkDto(code, linkFor(code), routine.isShareHasTargets());
    }

    /**
     * Turns the link off. Idempotent: a routine not shared stays not shared. An Explore routine leaves
     * Explore with it (Explore cards open the shared page).
     */
    @Transactional
    public void stopSharing(AccountAccess access, Long personId, Long routineId) {
        Routine routine = requireOwn(access, personId, routineId);
        if (routine.getShareCode() != null) {
            routine.stopSharing();
            routineRepository.saveAndFlush(routine);
        }
    }

    /**
     * Shares a routine for Explore on the admin's say-so (the admin Explore page's switch). The routine
     * belongs to the creator's login, not the admin, so this skips the "your own list" rule: the
     * caller has already checked the routine is the creator login's.
     */
    @Transactional
    public String shareForExplore(Routine routine) {
        return claimCode(routine, true);
    }

    // The routine's link, making one if it has none. Whichever request claims first wins and every
    // other gets that same code (RoutineRepository#claimShareCode); it is read back so this transaction
    // sees the winner's code, not its own guess. The link alone: Hibernate can't refresh a routine whose steps have
    // their lists loaded (SUBSELECT).
    private String claimCode(Routine routine, boolean targets) {
        if (routine.getShareCode() == null) {
            if (targets) {
                routineService.readyPlan(routine);
            }
            routineRepository.claimShareCode(routine.getId(), freshCode(), clock.instant(), targets);
            RoutineRepository.ShareLink link = routineRepository.findShareLinkById(routine.getId());
            routine.setShare(link.getShareCode(), link.getSharedAt(), link.isShareHasTargets());
        }
        return routine.getShareCode();
    }

    /** The routine, if it is this login's own to share, and to put a cover on ({@code CoverService}). */
    public Routine requireOwn(AccountAccess access, Long personId, Long routineId) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = routineService.requireVisibleRoutine(access, person, routineId);
        if (!routineService.mayShare(access, routine)) {
            // 403, not 404: the routine is on this person's list (backend-core.md). The app offers
            // Share only where this allows it (RoutineDto.canShare).
            throw new ForbiddenException("Only routines on your own list can be shared, and not one a trainer assigned you.");
        }
        return routine;
    }

    /** Another cover is a change to what the routine holds, for whoever added it or a program with it in. */
    public void markCoverChanged(Routine routine) {
        routine.markContentChanged();
        routineRepository.saveAndFlush(routine);
        routineRepository.markProgramsChanged(routine.getId(), true);
    }

    // A collision is about one in 10^17 per share; the unique index is the backstop for a race.
    private String freshCode() {
        for (int attempt = 0; attempt < 5; attempt++) {
            String code = ShareCodes.next();
            if (!routineRepository.existsByShareCode(code)) {
                return code;
            }
        }
        throw new IllegalStateException("Could not find an unused share code");
    }

    /** The link to hand out, on this environment's web app (app.huddle.fitness, app.dev..., or local's). */
    String linkFor(String code) {
        return links.webOrigin() + "/r/" + code;
    }

    // ── The public page ────────────────────────────────────────────────────────────────────────

    /** The routine behind a live link, as anyone sees it. The same 404 for every link that isn't live. */
    @Transactional(readOnly = true)
    public SharedRoutineDto view(String code) {
        return toShared(requireLive(code));
    }

    Routine requireLive(String code) {
        return links.findLive(code).orElseThrow(() -> new NotFoundException("This link isn't active."));
    }

    /** Whether a routine's link is live: it has a code and whoever shared it can use Huddle. */
    public boolean isLive(Routine routine) {
        return links.isLive(routine);
    }

    SharedRoutineDto toShared(Routine routine) {
        Optional<Creator> creator = creatorOf(routine);
        return toShared(routine, creator, imageRepository.forExercises(exerciseIds(List.of(routine))),
                musclesOf(List.of(routine)), covers.ofShared(List.of(routine.getId()), creator).get(routine.getId()));
    }

    /** Every exercise these routines use, for {@link ExerciseImageRepository#forExercises}. */
    public static List<Long> exerciseIds(Collection<Routine> routines) {
        return routines.stream()
                .flatMap(routine -> routine.getExercises().stream())
                .flatMap(step -> Stream.concat(Stream.of(step.getExercise()),
                        step.getAlternatives().stream().map(RoutineStepAlternative::getExercise)))
                .map(Exercise::getId)
                .distinct()
                .toList();
    }

    /** The muscles of the exercises these routines' steps ask for, for a shared step (SharedRoutineDto). */
    public Map<Long, ExerciseMuscles> musclesOf(Collection<Routine> routines) {
        return muscleResolver.forExercises(routines.stream()
                .flatMap(routine -> routine.getExercises().stream())
                .map(step -> step.getExercise().getId())
                .distinct()
                .toList());
    }

    public SharedRoutineDto toShared(Routine routine, Optional<Creator> creator, Map<Long, String> imageKeys,
                                     Map<Long, ExerciseMuscles> muscles, CoverDto cover) {
        return toShared(routine, routine.getShareCode(), routine.isShareHasTargets(),
                creator.map(Creator::getDisplayName).orElseGet(() -> links.sharedBy(routine)), creator, imageKeys, muscles,
                cover);
    }

    SharedRoutineDto toShared(Routine routine, String code, boolean targets, String sharedBy, Optional<Creator> creator,
                              Map<Long, String> imageKeys, Map<Long, ExerciseMuscles> muscles, CoverDto cover) {
        RoutineCircuits.Placed placed = RoutineCircuits.of(routine);
        List<SharedRoutineDto.Step> steps = routine.getExercises().stream()
                .map(step -> {
                    Exercise exercise = step.getExercise();
                    StepSettings settings = step.getSettings();
                    return new SharedRoutineDto.Step(exercise.getName(), exercise.getTrackingType(),
                            step.getSection(), settings.stepMode(), settings.durationSeconds(),
                            settings.restAfterSeconds(), settings.note(),
                            imageKeys.get(exercise.getId()),
                            step.getAlternatives().stream()
                                    .map(a -> new SharedRoutineDto.Alternative(a.getExercise().getName(), a.getNote(),
                                            imageKeys.get(a.getExercise().getId())))
                                    .toList(),
                            muscles.getOrDefault(exercise.getId(), ExerciseMuscles.NONE).primary(),
                            exercise.countsTowardMuscles(), exercise.getDistanceStyle(), exercise.getLoadType(),
                            placed.of(step) == null ? null : placed.indexOf(step) + 1L,
                            targets ? step.getPlan() : null);
                })
                .toList();
        return new SharedRoutineDto(code, routine.getName(), routine.getRoutineType(),
                routine.getRounds(), routine.getRoundRestSeconds(), routine.isRoundRestUntilReady(),
                sharedBy,
                creator.map(c -> new SharedRoutineDto.Creator(c.getKey(), c.getDisplayName(), c.getPhotoFocus()))
                        .orElse(null),
                steps, RoutineTags.workoutTypesOf(routine), routine.isSuggestedTagOff(), sharedCircuits(placed.toDtos()),
                cover);
    }

    private static List<CircuitDto> sharedCircuits(List<CircuitDto> circuits) {
        return IntStream.range(0, circuits.size()).mapToObj(i -> circuits.get(i).withId(i + 1L)).toList();
    }

    // A creator's routine is "From Huddle", not the Huddle login's person name. Asked by the routine's
    // creating login, which is the creator row's login.
    private Optional<Creator> creatorOf(Routine routine) {
        return creatorOf(routine.getCreatedByUserId());
    }

    Optional<Creator> creatorOf(Long createdByUserId) {
        return createdByUserId == null ? Optional.empty() : creatorRepository.findFirstByLoginUserId(createdByUserId);
    }

    // ── Add ────────────────────────────────────────────────────────────────────────────────────

    @Transactional
    public AddSharedRoutineResult add(AccountAccess access, String code, Long personId) {
        Routine source = requireLive(code);
        Person target = personService.requireWritablePerson(personId, access);

        // Your own routine is already in your list; a second Add opens the copy you have (Duet, B).
        // A Family routine is on everyone's in its household.
        if (routineRepository.findVisibleTo(source.getId(), target.getId(), access.accountId(),
                access.membersSeeEveryone()).isPresent()) {
            return new AddSharedRoutineResult(routineService.single(access, target, source), true);
        }
        Optional<Routine> existing = routineRepository.findCopiesOnListOf(target.getId(), access.accountId(),
                access.membersSeeEveryone(), source.getId()).stream().findFirst();
        if (existing.isPresent()) {
            return new AddSharedRoutineResult(routineService.single(access, target, existing.get()), true);
        }

        quotaService.requireRoutineCapacity(access.accountId(), target.getId(),
                routineRepository.countByPerson_IdAndProgramIdIsNull(target.getId()));
        String label = creatorOf(source).map(Creator::getDisplayName)
                .orElseGet(() -> links.sharedBy(source));

        Routine copy = copyOf(access, source, target, label, new HashMap<>(), source.isShareHasTargets());
        copy.setSortOrder(listOrder.topOf(target));
        save(access, source, copy);
        return new AddSharedRoutineResult(routineService.single(access, target, copy), false);
    }

    /**
     * The adder's own copy of a routine, not saved yet: {@link #save} does that. {@code adderExercise} is the
     * exercise the adder uses for each of the source's, so several routines added together share theirs.
     * {@code targets}: whether the link shows the plan's sets and reps, which the copy then has as its own.
     */
    Routine copyOf(AccountAccess access, Routine source, Person target, String label, Map<Long, Exercise> adderExercise,
                   boolean targets) {
        // The original name, kept (Duet, D): the card's "From Pat S. · your copy" tells it apart.
        Routine copy = new Routine(target, source.getName(), access.userId());
        copy.setRoutineType(source.getRoutineType());
        copy.markCopiedFrom(source.getId(), label, source.getVersion());

        int order = 0;
        for (RoutineExercise sourceStep : source.getExercises()) {
            Exercise exercise = adderExercise.computeIfAbsent(sourceStep.getExercise().getId(),
                    id -> exerciseForAdder(access, sourceStep.getExercise()));
            RoutineExercise step = new RoutineExercise(copy, exercise, order++);
            step.setSettings(sourceStep.getSettings());
            step.setSection(sourceStep.getSection());
            step.setSourceStepId(sourceStep.getId());
            step.setPlan(targets ? sourceStep.getPlan() : null);
            step.setAlternatives(alternativesForAdder(access, sourceStep, adderExercise));
            copy.getExercises().add(step);
        }
        RoutineCircuits.copyOnto(source, copy, true);
        return copy;
    }

    void save(AccountAccess access, Routine source, Routine copy) {
        routineRepository.saveAndFlush(copy);
        tags.copyFromLink(access, source, copy);
        takeCover(source, copy);
    }

    /** The creator's photo as it is now, for a copy just made or being updated. */
    boolean takeCover(Routine source, Routine copy) {
        return covers.takeForRoutine(source.getId(), source.getCreatedByUserId(), copy.getId(), copy.getCreatedByUserId());
    }

    /** Whether {@link #takeCover} would give the copy another photo. */
    boolean coverChanges(Routine source, Routine copy) {
        return covers.routineChanges(source.getId(), source.getCreatedByUserId(), copy.getId(), copy.getCreatedByUserId());
    }

    /**
     * A shared step's alternatives as this login's own exercises, each made once whatever steps it is on.
     */
    List<RoutineStepAlternative.Values> alternativesForAdder(AccountAccess access, RoutineExercise source,
                                                             Map<Long, Exercise> adderExercise) {
        List<RoutineStepAlternative.Values> out = new ArrayList<>();
        for (RoutineStepAlternative other : source.getAlternatives()) {
            out.add(new RoutineStepAlternative.Values(adderExercise.computeIfAbsent(other.getExercise().getId(),
                    id -> exerciseForAdder(access, other.getExercise())), other.getNote()));
        }
        return out;
    }

    /** The exercise this login uses for a shared step: Add's, and an update's new steps (RoutineUpdateService). */
    Exercise exerciseForAdder(AccountAccess access, Exercise source) {
        if (source.isGlobal() && !source.isDeleted()) {
            return source;
        }
        ExerciseMuscles muscles = muscleResolver.forExercise(source);
        ExerciseDto created = exerciseService.add(access, new ExerciseRequest(source.getName(), null,
                source.getTrackingType(), muscles.primary(), muscles.secondary(), source.getLoadType(),
                imageRepository.forExercise(source.getId())));
        return exerciseRepository.getReferenceById(created.id());
    }
}
