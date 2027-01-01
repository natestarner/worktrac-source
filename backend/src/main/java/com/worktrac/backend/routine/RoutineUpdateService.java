package com.worktrac.backend.routine;

import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseComparison;
import com.worktrac.backend.exercise.ExerciseImageRepository;
import com.worktrac.backend.exercise.SharedExercises;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "Pat S. updated this routine" on a copy made with Add: what changed, Update my copy, and Keep mine.
 * Nothing reaches a copy unless its person takes it.
 *
 * <p>The copy remembers the source's version it was made from ({@link Routine#isBehind}); no snapshot of
 * that version is stored. So the change list compares the copy as it is NOW with the source as it is now,
 * which on a copy nobody edited is exactly what the creator changed, and on an edited one is exactly
 * what updating would do to it.
 *
 * <p>An update keeps the row of every step still in the routine (targets, and the sets logged there,
 * hang off its id), so weights and reps stay. New steps get the person's own exercises the way Add
 * does. The source has to be live every time ({@link RoutineLinks}): a creator who stopped sharing
 * stops offering updates too.
 */
@Service
public class RoutineUpdateService {

    /** ApiError code: the source changed again since the person read the list. The app reads it afresh. */
    static final String CHANGED_AGAIN = "ROUTINE_CHANGED_AGAIN";

    private final RoutineRepository routineRepository;
    private final RoutineService routineService;
    private final RoutineShareService shareService;
    private final RoutineLinks links;
    private final PersonService personService;
    private final ExerciseImageRepository imageRepository;
    private final RoutineChoices choices;
    private final SharedExercises sharedExercises;
    private final RoutinesInUse inUse;

    public RoutineUpdateService(RoutineRepository routineRepository, RoutineService routineService,
                                RoutineShareService shareService, RoutineLinks links, PersonService personService,
                                ExerciseImageRepository imageRepository, RoutineChoices choices,
                                SharedExercises sharedExercises, RoutinesInUse inUse) {
        this.inUse = inUse;
        this.sharedExercises = sharedExercises;
        this.choices = choices;
        this.routineRepository = routineRepository;
        this.routineService = routineService;
        this.shareService = shareService;
        this.links = links;
        this.personService = personService;
        this.imageRepository = imageRepository;
    }

    @Transactional(readOnly = true)
    public RoutineUpdateDto changes(AccountAccess access, Long personId, Long routineId) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine copy = requireOwnCopy(access, person, routineId);
        Routine source = requireLiveSource(copy);
        RoutineChanges changes = changesBetween(access, copy, source, source.isShareHasTargets());
        List<RoutineUpdateDto.Detail> details = new ArrayList<>(changes.routineDetails());
        if (shareService.coverChanges(source, copy)) {
            details.add(new RoutineUpdateDto.Detail(RoutineUpdateDto.COVER, null, null));
        }
        return new RoutineUpdateDto(source.getVersion(), copy.getName(), copy.getSourceName(),
                copy.isEditedSinceCopy(), details,
                changes.steps(imageRepository.forExercises(RoutineShareService.exerciseIds(List.of(copy, source))),
                        choices.forRoutine(person.getId(), copy.getId())),
                changes.circuitsNow(), changes.circuitsThen());
    }

    /** Update my copy. Taking a version the copy already has answers with the copy as it is (a double tap). */
    @Transactional
    public RoutineDto update(AccountAccess access, Long personId, Long routineId, int version) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine copy = requireOwnCopy(access, person, routineId);
        if (copy.getSourceVersion() != null && copy.getSourceVersion() >= version) {
            return routineService.single(access, person, copy);
        }
        Routine source = requireLiveSource(copy);
        if (source.getVersion() != version) {
            throw new ConflictException("This routine has just changed again. Have another look before you update.",
                    CHANGED_AGAIN);
        }
        inUse.requireNobodyDoing(access, List.of(routineId), "update it");

        take(access, copy, source, new HashMap<>(), source.isShareHasTargets());
        // It has changed, for anybody who added a program of this person's with it in.
        routineRepository.markProgramsChanged(copy.getId(), true);
        return routineService.single(access, person, copy);
    }

    /** What an update would do to this copy, for its change list. */
    RoutineChanges changesBetween(AccountAccess access, Routine copy, Routine source, boolean targets) {
        return RoutineChanges.between(copy, source, targets, compare(access, copy, source));
    }

    private ExerciseComparison compare(AccountAccess access, Routine copy, Routine source) {
        return sharedExercises.compare(access, exercisesOf(copy), exercisesOf(source));
    }

    private static List<Exercise> exercisesOf(Routine routine) {
        return routine.getExercises().stream()
                .flatMap(step -> Stream.concat(Stream.of(step.getExercise()),
                        step.getAlternatives().stream().map(RoutineStepAlternative::getExercise)))
                .toList();
    }

    /**
     * Makes the copy match its source, and saves it. {@code own} is the person's exercise for each of the source's: what
     * the copy already has, whatever they have since called it, then more as steps need them, so several routines
     * updated together share theirs.
     * {@code targets}: whether the link shows the plan's sets and reps. The person's own stay over them.
     */
    void take(AccountAccess access, Routine copy, Routine source, Map<Long, Exercise> own, boolean targets) {
        String before = RoutineService.contentOf(copy) + RoutineService.planOf(copy);
        ExerciseComparison exercises = compare(access, copy, source);
        RoutineChanges changes = RoutineChanges.between(copy, source, targets, exercises);
        // Before anything of the routine is touched: this gives every routine with one of them in a new version, this
        // copy too.
        changes.keptExercises().forEach(exercise -> {
            sharedExercises.take(exercises, exercise.mine(), exercise.theirs());
            own.putIfAbsent(exercise.theirs().getId(), exercise.mine());
        });
        copy.setName(changes.nameAfter());
        copy.setRoutineType(source.getRoutineType());
        takeSteps(access, copy, source, changes, own, targets);
        RoutineCircuits.copyOnto(source, copy, true);
        if (shareService.takeCover(source, copy) | !before.equals(RoutineService.contentOf(copy) + RoutineService.planOf(copy))) {
            copy.markContentChanged();
        }
        copy.markUpdatedFromSource(source.getVersion(), !copy.getName().equals(source.getName()));
        routineRepository.saveAndFlush(copy);
    }

    // As RoutineService#keepSteps does it: a kept step's row is changed in place, never taken out and
    // put back, or orphanRemoval would delete it.
    private void takeSteps(AccountAccess access, Routine copy, Routine source, RoutineChanges changes,
                           Map<Long, Exercise> own, boolean targets) {
        List<RoutineExercise> newSteps = new ArrayList<>();
        for (int i = 0; i < source.getExercises().size(); i++) {
            RoutineExercise from = source.getExercises().get(i);
            RoutineExercise step = changes.keptAt(i);
            if (step == null) {
                Exercise exercise = own.computeIfAbsent(from.getExercise().getId(),
                        id -> shareService.exerciseForAdder(access, from.getExercise()));
                step = new RoutineExercise(copy, exercise, i);
                newSteps.add(step);
            }
            step.setSortOrder(i);
            step.setSettings(from.getSettings());
            step.setSection(from.getSection());
            step.setSourceStepId(from.getId());
            if (targets) {
                step.setPlan(from.getPlan());
            }
            step.setAlternatives(shareService.alternativesForAdder(access, from, own));
        }
        copy.getExercises().removeAll(changes.removed());
        copy.getExercises().addAll(newSteps);
        copy.getExercises().sort(Comparator.comparingInt(RoutineExercise::getSortOrder));
    }

    /** Keep mine: nothing is offered again until the source changes past this version. */
    @Transactional
    public void dismiss(AccountAccess access, Long personId, Long routineId, int version) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine copy = requireOwnCopy(access, person, routineId);
        Routine source = requireLiveSource(copy);
        // Never past what exists, or a bad number would silence updates that haven't happened yet.
        int seen = Math.min(version, source.getVersion());
        if (copy.isBehind(seen)) {
            copy.dismissUpdate(seen);
        }
    }

    // A copy this login may change. 403 rather than 404 for one it may not (backend-core.md): a family
    // routine is on everyone's list, and only whoever manages it can take an update for everyone.
    private Routine requireOwnCopy(AccountAccess access, Person person, Long routineId) {
        Routine copy = routineService.requireVisibleRoutine(access, person, routineId);
        if (!routineService.mayChange(access, copy)) {
            throw new ForbiddenException("Only whoever manages this family routine can update it.");
        }
        return copy;
    }

    private Routine requireLiveSource(Routine copy) {
        if (copy.getSourceRoutineId() == null) {
            throw new NotFoundException("This routine wasn't added from a link.");
        }
        return routineRepository.findById(copy.getSourceRoutineId()).filter(links::isLive)
                .orElseThrow(() -> new NotFoundException("The original isn't shared anymore, so there's nothing to update from."));
    }
}
