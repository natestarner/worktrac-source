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

import java.time.Instant;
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
 * <p>A program always has its own copy of every routine (Nate, 2026-12-30): it lives inside the program
 * ({@link Routine#getProgramId()}, V217), on nobody's list, not counted against anybody's limit, and gone when the
 * program no longer uses it. One picked from the Routines list is copied when the program is saved ({@link #takeIn}).
 * A program from before that names the listed routine itself until it is next saved.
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
    private final ProgramTargets programTargets;
    private final ExerciseImageRepository imageRepository;
    private final Covers covers;
    private final RoutineRunRepository runRepository;

    public ProgramRoutines(RoutineRepository routineRepository, RoutineService routineService,
                           FamilyRoutines familyRoutines, RoutineShareService shareService,
                           RoutineUpdateService updateService, RoutineLinks links, ProgramTargets programTargets,
                           ExerciseImageRepository imageRepository, Covers covers,
                           RoutineRunRepository runRepository) {
        this.routineRepository = routineRepository;
        this.routineService = routineService;
        this.familyRoutines = familyRoutines;
        this.shareService = shareService;
        this.updateService = updateService;
        this.links = links;
        this.programTargets = programTargets;
        this.imageRepository = imageRepository;
        this.covers = covers;
        this.runRepository = runRepository;
    }

    /**
     * The routines a program names, by id: each on this person's list, or this program's own. Anything
     * else, another program's own routine included, is a 404.
     *
     * @param programId null for a program being made, which has none of its own yet
     */
    public Map<Long, Routine> requireUsable(AccountAccess access, Person person, Long programId, Long copyOf, Set<Long> ids) {
        Map<Long, Routine> found = routineRepository.findAllVisibleTo(ids, person.getId(), access.accountId(),
                        access.membersSeeEveryone()).stream()
                .filter(r -> r.getProgramId() == null || r.getProgramId().equals(programId) || r.getProgramId().equals(copyOf))
                .collect(Collectors.toMap(Routine::getId, routine -> routine));
        if (!found.keySet().containsAll(ids)) {
            throw new NotFoundException("We couldn't find that routine.");
        }
        return found;
    }

    /**
     * What a save's routines are inside the program, by the id the save gave each.
     *
     * @param steps  for each routine from a Routines list: the save's step ids, and what they are called in the copy
     * @param edited whether any of the copies was changed on the way in
     */
    public record Taken(Map<Long, Routine> routines, Map<Long, Map<Long, Long>> steps, boolean edited) {

        public Routine of(Long routineId) {
            return routines.get(routineId);
        }

        /** A step the save named, as the program's own routine calls it. */
        public Long step(Long routineId, Long stepId) {
            return steps.getOrDefault(routineId, Map.of()).getOrDefault(stepId, stepId);
        }
    }

    /**
     * Each routine a save names, as the program's own: one that lives in the program is itself, and one from a
     * Routines list, or from the program this is a duplicate of, is copied, with everybody's targets and choices. The program is there already; its workouts may
     * still name a listed one (a program from before this), and what everybody aims for in those moves with them.
     *
     * @param asked  the routines by the id the save gave each, on somebody's Routines list or living in this program.
     *               An id below 0 is a further copy of a listed one, beside whatever copy the program has
     * @param copied the program's own copies that the save calls by the listed routine's id, by that id: a save sent
     *               again after its answer was lost doesn't make a second copy
     * @param edits  changes made while the program was being built, by the id the save gave each. A step new in them has
     *               an id of the save's own making, below 0, so a week's targets can name it
     * @param before the routines the program's workouts named until now
     */
    public Taken takeIn(AccountAccess access, Person person, Person owner, Long programId, boolean family,
                        Map<Long, Routine> asked, Map<Long, Routine> copied, Map<Long, RoutineRequest> edits,
                        Set<Long> before) {
        Map<Long, Routine> routines = new HashMap<>();
        Map<Long, Map<Long, Long>> steps = new HashMap<>();
        boolean edited = false;
        for (Map.Entry<Long, Routine> named : asked.entrySet()) {
            Long id = named.getKey();
            Routine listed = named.getValue();
            if (programId.equals(listed.getProgramId())) {
                routines.put(id, listed);
                continue;
            }
            Routine there = copied.get(id);
            Routine copy = there != null ? there : routineService.copyIntoProgram(access, listed, owner, programId);
            Map<Long, Long> renamed = RoutineExercise.stepsByPlace(listed, copy);
            if (before.contains(id)) {
                programTargets.moveSteps(programId, renamed);
                programTargets.moveCopies(programId, listed, copy, renamed);
            }
            if (family) {
                routineService.shareForProgram(access, copy);
            }
            RoutineRequest changes = edits.get(id);
            if (changes != null) {
                edited = true;
                renamed.putAll(routineService.editInProgram(access, person, copy, changes, renamed));
            }
            routines.put(id, copy);
            steps.put(id, renamed);
        }
        return new Taken(routines, steps, edited);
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
    public void deleteUnused(AccountAccess access, Long programId, Set<Routine> used) {
        Set<Long> kept = used.stream().map(Routine::getId).collect(Collectors.toSet());
        List<Routine> gone = routineRepository.findByProgramId(programId).stream()
                .filter(routine -> !kept.contains(routine.getId())).toList();
        handBackRuns(access, gone);
        routineRepository.deleteAll(gone);
    }

    // What was done in a copy stays counted on the routine it was made from.
    private void handBackRuns(AccountAccess access, List<Routine> gone) {
        List<Long> copies = gone.stream().filter(Routine::isProgramsCopy).map(Routine::getId).toList();
        if (!copies.isEmpty()) {
            runRepository.moveHistoryOf(access.accountId(), copies);
            runRepository.handBack(access.accountId(), copies);
        }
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

        /** The same for somebody it is given to: whoever gives it is who it is from, and whose it is to share. */
        public Routine give(Long programId, Person person, Routine source, Instant now) {
            Routine copy = copyInto(programId, person, source);
            if (!access.isSelf(person.getId())) {
                copy.markAssignedBy(access.userId(), now);
            }
            covers.copyWithin(source.getId(), copy.getId());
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
    public void deleteAllOf(AccountAccess access, Long programId) {
        handBackRuns(access, routineRepository.findByProgramId(programId));
        routineRepository.deleteAllOfProgram(programId);
    }
}
