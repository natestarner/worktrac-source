package com.worktrac.backend.routine;

import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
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

    public ProgramRoutines(RoutineRepository routineRepository, RoutineService routineService,
                           FamilyRoutines familyRoutines) {
        this.routineRepository = routineRepository;
        this.routineService = routineService;
        this.familyRoutines = familyRoutines;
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

    /** These routines as this person sees them, in the order given. */
    public List<RoutineDto> view(AccountAccess access, Person person, List<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        Map<Long, Routine> byId = routineRepository.findWithStepsByIdIn(ids).stream()
                .collect(Collectors.toMap(Routine::getId, routine -> routine));
        return routineService.view(access, person, ids.stream().map(byId::get).filter(Objects::nonNull).toList());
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

    /** Every routine that lives inside the program, before the program itself goes. */
    public void deleteAllOf(Long programId) {
        routineRepository.deleteAllOfProgram(programId);
    }
}
