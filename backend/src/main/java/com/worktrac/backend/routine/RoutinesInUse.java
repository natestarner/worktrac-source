package com.worktrac.backend.routine;

import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.workoutsession.WorkoutSessionService;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.Collection;
import java.util.List;

/**
 * A routine isn't changed, updated or deleted while somebody is doing it, nor is a program with it in: the steps would
 * move under their workout (Nate, 2026-12-31: disallow it, rather than support it).
 *
 * <p>Doing it means a run with a set in it, in a workout that is still going, so one nobody ended locks nothing for
 * longer than that workout stays open. What is part of doing it stays allowed: Swap, their own targets, a weight raised.
 */
@Component
public class RoutinesInUse {

    private final RoutineRunRepository runRepository;
    private final Clock clock;

    public RoutinesInUse(RoutineRunRepository runRepository, Clock clock) {
        this.runRepository = runRepository;
        this.clock = clock;
    }

    /** {@code todo}: what is being refused, as in "You can {todo} once Ana has finished." */
    public void requireNobodyDoing(AccountAccess access, Collection<Long> routineIds, String todo) {
        if (routineIds.isEmpty()) {
            return;
        }
        List<Object[]> doing = runRepository.findBeingDone(routineIds, access.accountId(),
                clock.instant().minus(WorkoutSessionService.AUTOCLOSE), Limit.of(1));
        if (doing.isEmpty()) {
            return;
        }
        Person person = (Person) doing.get(0)[0];
        String routine = (String) doing.get(0)[1];
        if (access.isSelf(person.getId())) {
            throw new ConflictException("You're doing " + routine + " now. You can " + todo + " once you've finished.");
        }
        // A trainer's clients don't learn about each other.
        boolean named = access.has(Permission.VIEW_OTHER_PEOPLE);
        throw new ConflictException((named ? person.getName() : "Somebody") + " is doing " + routine + " now. You can "
                + todo + " once " + (named ? person.getName() + " has" : "they have") + " finished.");
    }
}
