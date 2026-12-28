package com.worktrac.backend.routine;

import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseImageRepository;
import com.worktrac.backend.exercise.ExerciseMuscles;
import com.worktrac.backend.explore.Creator;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import org.hibernate.Hibernate;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * What a program may do with routines: the one way from the {@code program} package to them.
 *
 * <p>A program's workouts are ordinary routines, of two sorts. Some are on the person's Routines list and
 * only named by the program. The others live inside it ({@link Routine#getProgramId()}, V217): on nobody's
 * list, not counted against anybody's limit, and gone when the program no longer uses them.
 *
 * <p>Called inside {@code ProgramService}'s transactions, after its person guard has run.
 */
@Component
public class ProgramRoutines {

    private final RoutineRepository routineRepository;
    private final RoutineService routineService;
    private final FamilyRoutines familyRoutines;
    private final RoutineShareService shareService;
    private final RoutineUpdateService updateService;
    private final RoutineLinks links;
    private final ExerciseImageRepository imageRepository;
    private final Covers covers;

    public ProgramRoutines(RoutineRepository routineRepository, RoutineService routineService,
                           FamilyRoutines familyRoutines, RoutineShareService shareService,
                           RoutineUpdateService updateService, RoutineLinks links,
                           ExerciseImageRepository imageRepository, Covers covers) {
        this.routineRepository = routineRepository;
        this.routineService = routineService;
        this.familyRoutines = familyRoutines;
        this.shareService = shareService;
        this.updateService = updateService;
        this.links = links;
        this.imageRepository = imageRepository;
        this.covers = covers;
    }

    /**
     * The routines a program names, by id: each on this person's list, or this program's own. Anything
     * else, another program's own routine included, is a 404.
     *
     * @param programId null for a program being made, which has none of its own yet
     */
    public Map<Long, Routine> requireUsable(AccountAccess access, Person person, Long programId, Set<Long> ids) {
        Map<Long, Routine> found = routineRepository.findAllVisibleTo(ids, person.getId(), access.accountId(),
                        access.membersSeeEveryone()).stream()
                .filter(r -> r.getProgramId() == null || r.getProgramId().equals(programId))
                .collect(Collectors.toMap(Routine::getId, routine -> routine));
        if (!found.keySet().containsAll(ids)) {
            throw new NotFoundException("We couldn't find that routine.");
        }
        return found;
    }

    /** Everyone doing the program needs its routines, so each that isn't Family yet becomes so. */
    public void shareWithFamily(AccountAccess access, Collection<Routine> routines) {
        for (Routine routine : routines) {
            if (!routine.isFamily()) {
                routineService.shareForProgram(access, routine);
            }
        }
    }

    public Person primaryPersonOf(Person person) {
        return familyRoutines.primaryPersonOf(person);
    }

    /** The program's own routines that it no longer uses. */
    public void deleteUnused(Long programId, Set<Routine> used) {
        Set<Long> kept = used.stream().map(Routine::getId).collect(Collectors.toSet());
        routineRepository.deleteAll(routineRepository.findByProgramId(programId).stream()
                .filter(routine -> !kept.contains(routine.getId())).toList());
    }

    public List<Routine> livingIn(Long programId) {
        return routineRepository.findByProgramId(programId);
    }

    // ── Sharing a program by link: a routine's own rules, asked for a program ──────────────────

    /** Whose a program is to share: {@link FamilyRoutines#makerOf}. */
    public Person makerOf(Person owner, boolean family, Long createdByUserId) {
        return familyRoutines.makerOf(owner, family, createdByUserId);
    }

    /** Whether links this person shared are live ({@link RoutineLinks}). */
    public boolean canUseHuddle(Person sharer) {
        return links.canUseHuddle(sharer);
    }

    public String linkTo(String path) {
        return links.webOrigin() + path;
    }

    public Optional<Creator> creatorOf(Long createdByUserId) {
        return shareService.creatorOf(createdByUserId);
    }

    /** Before the program gets a link, which shows its routines' sets and reps too ({@link RoutineService#readyPlan}). */
    public void readyPlans(Collection<Routine> routines) {
        routines.forEach(routineService::readyPlan);
    }

    /**
     * These routines as a program's page shows them to anyone with its link, by id. Never with a code: a
     * routine in it may have a link of its own, which is its owner's to hand out.
     */
    public Map<Long, SharedRoutineDto> asShared(Collection<Long> ids, String sharedBy, Optional<Creator> creator) {
        List<Routine> routines = routineRepository.findWithStepsByIdIn(ids);
        Map<Long, String> imageKeys = imageRepository.forExercises(RoutineShareService.exerciseIds(routines));
        Map<Long, ExerciseMuscles> muscles = shareService.musclesOf(routines);
        Map<Long, CoverDto> photos = covers.ofShared(ids, creator);
        return routines.stream().collect(Collectors.toMap(Routine::getId,
                routine -> shareService.toShared(routine, null, true, sharedBy, creator, imageKeys, muscles,
                        photos.get(routine.getId()))));
    }

    /**
     * Copies shared routines into a program, each living in it. One of these for one Add or one update, so
     * an exercise the person needs is looked up or made once however many routines use it.
     */
    public final class Copier {

        private final AccountAccess access;
        private final String label;
        private final Map<Long, Exercise> own = new HashMap<>();

        private Copier(AccountAccess access, String label) {
            this.access = access;
            this.label = label;
        }

        public Routine copyInto(Long programId, Person person, Routine source) {
            Routine copy = shareService.copyOf(access, source, person, label, own, true);
            copy.livesIn(programId);
            shareService.save(access, source, copy);
            return copy;
        }

        /** Makes a copy in the program match its source again ({@link RoutineUpdateService}). */
        public void update(Routine copy, Routine source) {
            updateService.take(access, copy, source, own, true);
        }
    }

    /**
     * Reads these routines whole, in a handful of queries, before any is copied. Every save forgets which rows were
     * read together, so from the second copy on each routine's circuits, tags and alternatives were read by themselves.
     */
    public void loadWhole(Collection<Long> ids) {
        for (Routine routine : routineRepository.findWithStepsByIdIn(ids)) {
            Hibernate.initialize(routine.getCircuits());
            Hibernate.initialize(routine.getTags());
            routine.getExercises().forEach(step -> {
                Hibernate.initialize(step.getAlternatives());
                step.getPlan();
            });
        }
    }

    public Copier copier(AccountAccess access, String label) {
        return new Copier(access, label);
    }

    /** What {@link Copier#update} would change in a copy, counted: its exercises added, taken out, changed or moved. */
    public RoutineChangeCounts changeCounts(AccountAccess access, Routine copy, Routine source) {
        return RoutineChangeCounts.of(updateService.changesBetween(access, copy, source, true),
                shareService.coverChanges(source, copy));
    }

    /** Every routine that lives inside the program, before the program itself goes. */
    public void deleteAllOf(Long programId) {
        routineRepository.deleteAllOfProgram(programId);
    }
}
