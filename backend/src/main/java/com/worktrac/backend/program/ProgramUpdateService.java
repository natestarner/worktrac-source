package com.worktrac.backend.program;

import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.program.ProgramUpdateDto.ChangedRoutine;
import com.worktrac.backend.program.ProgramUpdateDto.Workout;
import com.worktrac.backend.routine.PlanTarget;
import com.worktrac.backend.routine.ProgramRoutines;
import com.worktrac.backend.routine.ProgramTargets;
import com.worktrac.backend.routine.Routine;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "Pat S. updated this program" on a copy made with Add: what changed, Update my copy, and Keep mine. A
 * routine's rules ({@code RoutineUpdateService}), for the whole program at once: nothing reaches a copy unless
 * its person takes it, and only while the original is still shared.
 *
 * <p>Somebody partway through keeps their place. A workout keeps its row, so what they did in it stays with it;
 * a finished one that is taken out still counts; a new one behind them is skipped, not next
 * ({@code ProgramService#saveChanged}).
 */
@Service
public class ProgramUpdateService {

    /** ApiError code: the source changed again since the person read the list. The app reads it afresh. */
    static final String CHANGED_AGAIN = "PROGRAM_CHANGED_AGAIN";

    private final ProgramRepository programRepository;
    private final ProgramService programService;
    private final ProgramRoutines programRoutines;
    private final ProgramTargets programTargets;
    private final PersonService personService;
    private final Covers covers;

    public ProgramUpdateService(ProgramRepository programRepository, ProgramService programService,
                                ProgramRoutines programRoutines, ProgramTargets programTargets,
                                PersonService personService, Covers covers) {
        this.programTargets = programTargets;
        this.programRepository = programRepository;
        this.programService = programService;
        this.programRoutines = programRoutines;
        this.personService = personService;
        this.covers = covers;
    }

    @Transactional(readOnly = true)
    public ProgramUpdateDto changes(AccountAccess access, Long personId, Long programId) {
        Person person = personService.requireWritablePerson(personId, access);
        Program copy = requireOwnCopy(access, person, programId);
        Program source = requireLiveSource(copy);
        ProgramChanges changes = changesBetween(copy, source);

        List<Workout> workouts = new ArrayList<>();
        for (ProgramChanges.Slot slot : changes.slots()) {
            int week = slot.source().getWeek();
            String theirs = slot.source().getRoutine().getName();
            if (slot.row() == null) {
                workouts.add(new Workout(ProgramUpdateDto.ADDED, week, null, theirs, null));
                continue;
            }
            String mine = slot.row().getRoutine().getName();
            if (slot.replaced()) {
                workouts.add(new Workout(ProgramUpdateDto.REPLACED, week, null, mine, theirs));
            }
            if (slot.row().getWeek() != week) {
                workouts.add(new Workout(ProgramUpdateDto.MOVED, week, slot.row().getWeek(),
                        slot.replaced() ? theirs : mine, null));
            }
        }
        changes.removed().forEach(row -> workouts.add(
                new Workout(ProgramUpdateDto.REMOVED, row.getWeek(), null, row.getRoutine().getName(), null)));

        List<ChangedRoutine> routines = new ArrayList<>();
        changes.changedRoutines().forEach((theirs, mine) -> routines.add(new ChangedRoutine(mine.getName(),
                mine.isEditedSinceCopy(), programRoutines.changeCounts(access, mine, theirs))));
        return new ProgramUpdateDto(source.getVersion(), copy.getSourceName(),
                changes.nameAfter().equals(copy.getName()) ? null : changes.nameAfter(),
                copy.getTimesAround(), source.getTimesAround() == copy.getTimesAround() ? null : source.getTimesAround(),
                !Objects.equals(changes.noteAfter(), copy.getNote()), workouts,
                changes.reorderedWeeks().stream().sorted().toList(), routines,
                changes.renamedWeeks().stream().map(week -> new ProgramUpdateDto.WeekText(week,
                        name(changes.weeksAfter().get(week)), name(copy.getWeeks().get(week)))).toList(),
                ProgramPlans.changedWeeks(changes, programTargets.plansOf(List.of(source.getId())),
                        programTargets.plansOf(List.of(copy.getId()))),
                covers.programChanges(source.getId(), source.getCreatedByUserId(), copy.getId(), copy.getCreatedByUserId()));
    }

    private static String name(ProgramWeek week) {
        return week == null ? null : week.name();
    }

    /** Update my copy. Taking a version the copy already has answers with the copy as it is (a double tap). */
    @Transactional
    public ProgramDto update(AccountAccess access, Long personId, Long programId, int version) {
        Person person = personService.requireWritablePerson(personId, access);
        Program copy = requireOwnCopy(access, person, programId);
        if (copy.getSourceVersion() != null && copy.getSourceVersion() >= version) {
            return programService.single(access, person, copy);
        }
        Program source = requireLiveSource(copy);
        if (source.getVersion() != version) {
            throw new ConflictException("This program has just changed again. Have another look before you update.",
                    CHANGED_AGAIN);
        }
        programService.requireNobodyDoing(access, copy, "update the program");

        String before = ProgramService.contentOf(copy);
        Set<Long> workoutsBefore = ProgramService.workoutIds(copy);
        ProgramChanges changes = changesBetween(copy, source);
        Map<Routine, Routine> changed = changes.changedRoutines();
        ProgramRoutines.Copier copier = programRoutines.copier(access, copy.getSourceName());
        changed.forEach((theirs, mine) -> copier.update(mine, theirs));
        // First: which weeks keep their own is asked of the copy as it was.
        copy.setWeeks(changes.weeksAfter());
        takeWorkouts(copy, changes, copier);
        copy.setName(changes.nameAfter());
        copy.setNote(changes.noteAfter());
        copy.setTimesAround(source.getTimesAround());
        boolean newCover = covers.takeForProgram(source.getId(), source.getCreatedByUserId(), copy.getId(), copy.getCreatedByUserId());
        boolean contentChanged = newCover || !changed.isEmpty() || !before.equals(ProgramService.contentOf(copy));
        if (contentChanged) {
            copy.markContentChanged();
        }
        copy.markUpdatedFromSource(version, stillTheirs(copy, source));
        programService.saveChanged(access, copy, workoutsBefore);
        // The plan's alone: whatever they aim for themselves in a week stays theirs, over it.
        Map<Long, Map<Long, PlanTarget>> plans = programTargets.plansOf(List.of(copy.getId()));
        programTargets.writePlan(copy.getId(), ProgramPlans.taken(copy, source, programTargets.plansOf(List.of(source.getId()))));
        if (!contentChanged && !plans.equals(programTargets.plansOf(List.of(copy.getId())))) {
            copy.markPlanChanged();
        }
        return programService.single(access, person, copy);
    }

    private void takeWorkouts(Program copy, ProgramChanges changes, ProgramRoutines.Copier copier) {
        List<ProgramWorkout> removed = changes.removed();
        Map<Long, Routine> made = new HashMap<>();
        List<ProgramWorkout> added = new ArrayList<>();
        int place = 0;
        for (ProgramChanges.Slot slot : changes.slots()) {
            Routine theirs = slot.source().getRoutine();
            ProgramWorkout row = slot.row();
            if (row == null || slot.replaced()) {
                Routine mine = changes.ownFor(theirs) != null ? changes.ownFor(theirs)
                        : made.computeIfAbsent(theirs.getId(), id -> copier.copyInto(copy.getId(), copy.getPerson(), theirs));
                if (row == null) {
                    row = new ProgramWorkout(copy, mine, slot.source().getId());
                    added.add(row);
                }
                row.setRoutine(mine);
            }
            row.moveTo(slot.source().getWeek(), place++);
        }
        // The ones they put in themselves stay in their week, after the creator's.
        for (ProgramWorkout row : copy.getWorkouts()) {
            if (row.getSourceWorkoutId() == null) {
                row.moveTo(row.getWeek(), place++);
            }
        }
        copy.getWorkouts().removeAll(removed);
        copy.getWorkouts().addAll(added);
        ProgramService.arrange(copy);
    }

    // Something of the person's own is still in it, so the next update leaves the name alone too.
    private static boolean stillTheirs(Program copy, Program source) {
        return !copy.getName().equals(source.getName()) || !Objects.equals(copy.getNote(), source.getNote())
                || !copy.getWeeks().equals(source.getWeeks())
                || copy.getWorkouts().stream().anyMatch(row -> row.getSourceWorkoutId() == null
                        || ProgramChanges.isTheirs(row.getRoutine()) || row.getRoutine().isEditedSinceCopy());
    }

    /** Keep mine: nothing is offered again until the source changes past this version. */
    @Transactional
    public void dismiss(AccountAccess access, Long personId, Long programId, int version) {
        Person person = personService.requireWritablePerson(personId, access);
        Program copy = requireOwnCopy(access, person, programId);
        // Never past what exists, or a bad number would silence updates that haven't happened yet.
        int seen = Math.min(version, requireLiveSource(copy).getVersion());
        if (copy.isBehind(seen)) {
            copy.dismissUpdate(seen);
        }
    }

    private ProgramChanges changesBetween(Program copy, Program source) {
        return ProgramChanges.between(copy, source, programRoutines.livingIn(copy.getId()));
    }

    private Program requireOwnCopy(AccountAccess access, Person person, Long programId) {
        Program copy = programService.requireVisible(access, person, programId);
        if (!programService.mayChange(access, copy)) {
            throw new ForbiddenException("Only whoever manages this family program can update it.");
        }
        return copy;
    }

    private Program requireLiveSource(Program copy) {
        if (copy.getSourceProgramId() == null) {
            throw new NotFoundException("This program wasn't added from a link.");
        }
        return programRepository.findById(copy.getSourceProgramId()).filter(programService::isLive)
                .orElseThrow(() -> new NotFoundException("The original isn't shared anymore, so there's nothing to update from."));
    }
}
