package com.worktrac.backend.exercise;

import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The ONE answer to "may this login use exercise {id} for this person?" (Duet loop 3, P1).
 *
 * <p>Every route that takes an exercise id asks here: rename, muscles, load type, favourite,
 * standing note, tags, custom fields, a set, a session note, a routine's steps, and the Log picker's
 * own filter. Before this there were five private copies that each asked only "global, or in this
 * account?", so a private Pro client could PUT another client's exercise id and read its name and
 * creator back -- the medical-disclosure case coaching.md describes, reached by id instead of by
 * picker.
 *
 * <p>Two answers:
 * <ul>
 *   <li>A login that sees the whole catalogue (a family, an owner, an assistant): global rows and
 *       this account's own, exactly as before.</li>
 *   <li>A private member: what the picker shows them (library, their own, staff's, unstamped), plus
 *       anything already in this PERSON's own data (their sets, their routines' steps) -- see
 *       {@link ExerciseRepository#findUsableByMember} for why.</li>
 * </ul>
 * Anything else is 404 with the same sentence as an id that does not exist, so a probe cannot tell
 * "someone else's" from "nobody's" (backend-core.md's 404/403 asymmetry: not visible is 404).
 *
 * <p>⚠️ CREATE stays unfiltered. {@code ExerciseService.add} never asks here, because creating is a
 * durable write and a 4xx would discard it along with every set queued behind its temp id.
 */
@Component
public class ExerciseVisibility {

    static final String NOT_FOUND = "We couldn't find that exercise.";

    private final ExerciseRepository exerciseRepository;

    public ExerciseVisibility(ExerciseRepository exerciseRepository) {
        this.exerciseRepository = exerciseRepository;
    }

    // ⚠️ Asks for the PERMISSION, not for the role or the tier. VIEW_OTHER_PEOPLE is what an OWNER
    // and a MANAGER hold and a private member does not, so this stays correct as roles are added
    // without becoming a second place that branches on one.
    public static boolean seesWholeCatalogue(AccountAccess access) {
        return access.membersSeeEveryone() || access.has(Permission.VIEW_OTHER_PEOPLE);
    }

    /**
     * One exercise, for a route acting on {@code personId}. Pass the caller's own self person for a
     * route with no person in it (rename, muscles, load type): a private member acts only on
     * themselves, and a null one fails closed (nothing is "their own data").
     */
    public Exercise requireUsable(AccountAccess access, Long personId, Long exerciseId) {
        return requireAllUsable(access, personId, List.of(exerciseId)).get(0);
    }

    /** Every id usable, in the caller's order (it is a routine's step order); any other one is a 404. */
    public List<Exercise> requireAllUsable(AccountAccess access, Long personId, List<Long> exerciseIds) {
        Map<Long, Exercise> byId = new HashMap<>();
        for (Exercise exercise : usableAmong(access, personId, exerciseIds)) {
            byId.put(exercise.getId(), exercise);
        }
        List<Exercise> resolved = new ArrayList<>(exerciseIds.size());
        for (Long exerciseId : exerciseIds) {
            Exercise exercise = exerciseId == null ? null : byId.get(exerciseId);
            if (exercise == null) {
                throw new NotFoundException(NOT_FOUND);
            }
            resolved.add(exercise);
        }
        return resolved;
    }

    /**
     * The usable ones among {@code exerciseIds}, in no particular order, in ONE query. Bounded by the
     * caller's list (a routine's steps, a person's distinct picker rows), never by history.
     */
    public List<Exercise> usableAmong(AccountAccess access, Long personId, Collection<Long> exerciseIds) {
        Set<Long> ids = new LinkedHashSet<>();
        for (Long id : exerciseIds) {
            if (id != null) {
                ids.add(id);
            }
        }
        if (ids.isEmpty()) {
            return List.of();
        }
        if (seesWholeCatalogue(access)) {
            return exerciseRepository.findAllById(ids).stream()
                    .filter(exercise -> exercise.isGlobal()
                            || exercise.getAccount().getId().equals(access.accountId()))
                    .toList();
        }
        // -1, never null: `s.person.id = NULL` is unknown in SQL, which is the right answer, but a
        // bound null is a driver detail nobody should have to reason about. No person has id -1.
        Long person = personId == null ? -1L : personId;
        return exerciseRepository.findUsableByMember(ids, access.accountId(), access.userId(), person);
    }
}
