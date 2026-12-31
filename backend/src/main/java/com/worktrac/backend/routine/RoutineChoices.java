package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.person.Person;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Which exercise each person does at a step instead of the routine's own: the one reader and writer of
 * {@code routine_step_choices} (V183). Personal like a target, so it never counts as changing the routine:
 * it is not in {@code RoutineService#contentOf}, and a copy whose person chose theirs isn't an edited one.
 *
 * <p>Called inside the caller's transaction, after its person guard; nothing here decides who may do what.
 */
@Component
public class RoutineChoices {

    private final RoutineStepChoiceRepository repository;

    public RoutineChoices(RoutineStepChoiceRepository repository) {
        this.repository = repository;
    }

    /** Every choice the person has, by step: one statement, whatever the list. */
    Map<Long, Exercise> ownByStep(Long personId) {
        return byStep(repository.findByPersonId(personId));
    }

    Map<Long, Exercise> forRoutine(Long personId, Long routineId) {
        return byStep(repository.findForRoutine(personId, routineId));
    }

    private static Map<Long, Exercise> byStep(List<RoutineStepChoice> choices) {
        Map<Long, Exercise> out = new HashMap<>();
        for (RoutineStepChoice choice : choices) {
            out.put(choice.getStepId(), choice.getExercise());
        }
        return out;
    }

    /**
     * The person's choices on this routine, for the steps named: the step's own exercise means none. A step
     * left out keeps its choice.
     */
    void write(Person person, Routine routine, Map<RoutineExercise, Exercise> chosen) {
        if (chosen.isEmpty()) {
            return;
        }
        Map<Long, RoutineStepChoice> existing = new HashMap<>();
        for (RoutineStepChoice choice : repository.findForRoutine(person.getId(), routine.getId())) {
            existing.put(choice.getStepId(), choice);
        }
        chosen.forEach((step, exercise) -> {
            RoutineStepChoice row = existing.get(step.getId());
            if (exercise.getId().equals(step.getExercise().getId())) {
                if (row != null) {
                    repository.delete(row);
                }
            } else if (row == null) {
                repository.save(new RoutineStepChoice(step.getId(), person.getId(), exercise));
            } else {
                row.setExercise(exercise);
            }
        });
    }

    /** A copy keeps what its own person already chose on the original, and never somebody else's choice. */
    void copyOnto(Routine source, Person target, Routine copy) {
        Map<Long, Exercise> theirs = forRoutine(target.getId(), source.getId());
        Map<RoutineExercise, Exercise> chosen = new HashMap<>();
        for (int i = 0; i < copy.getExercises().size() && i < source.getExercises().size(); i++) {
            Exercise exercise = theirs.get(source.getExercises().get(i).getId());
            if (exercise != null) {
                chosen.put(copy.getExercises().get(i), exercise);
            }
        }
        write(target, copy, chosen);
    }

    /** Everybody's choices on {@code source}, on the same steps of {@code copy}. */
    void copyForEveryone(Routine source, Routine copy) {
        Map<Long, Long> steps = RoutineExercise.stepsByPlace(source, copy);
        for (RoutineStepChoice from : repository.findForRoutine(source.getId())) {
            repository.save(new RoutineStepChoice(steps.get(from.getStepId()), from.getPersonId(), from.getExercise()));
        }
        repository.flush();
    }
}
