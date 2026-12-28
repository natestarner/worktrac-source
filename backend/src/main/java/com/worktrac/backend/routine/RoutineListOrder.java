package com.worktrac.backend.routine;

import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Where each routine sits in each person's Routines list: the one place that reads or writes a
 * routine's position (phase 2a, Nate, Dec 6: one list, family routines placed wherever each person
 * wants them).
 *
 * <p>A routine's place has ONE home per list. In its own person's list it is the routine's
 * {@code sort_order} (V61/V62); in anybody else's (a family routine) it is that
 * person's {@link RoutineListPosition} row (V140). Never a second copy of either.
 *
 * <p>Called from {@link RoutineService} inside its transactions, after the person guard has run;
 * nothing here decides who may do what.
 */
@Component
public class RoutineListOrder {

    private final RoutineRepository routineRepository;
    private final RoutineExerciseRepository stepRepository;
    private final RoutineListPositionRepository positionRepository;
    private final PersonRepository personRepository;

    public RoutineListOrder(RoutineRepository routineRepository, RoutineExerciseRepository stepRepository,
                            RoutineListPositionRepository positionRepository, PersonRepository personRepository) {
        this.routineRepository = routineRepository;
        this.stepRepository = stepRepository;
        this.positionRepository = positionRepository;
        this.personRepository = personRepository;
    }

    /**
     * Everything on the person's list, in their order. A family routine they have no row for yet (they
     * joined the household after it was shared) sits at the top, newest first, until they arrange
     * their list.
     */
    public List<Routine> listFor(AccountAccess access, Person person) {
        List<Routine> listed = listed(access, person);
        if (listed.stream().allMatch(r -> isOwn(r, person))) {
            return listed; // already in sort_order, id order: most households, and no second query
        }
        Map<Long, RoutineListPosition> positions = positionsByRoutine(person);
        List<Routine> unplaced = new ArrayList<>();
        List<Routine> placed = new ArrayList<>();
        Map<Long, Integer> place = new HashMap<>();
        for (Routine routine : listed) {
            if (isOwn(routine, person)) {
                place.put(routine.getId(), routine.getSortOrder());
                placed.add(routine);
            } else if (positions.containsKey(routine.getId())) {
                place.put(routine.getId(), positions.get(routine.getId()).getSortOrder());
                placed.add(routine);
            } else {
                unplaced.add(routine);
            }
        }
        unplaced.sort(Comparator.comparing(Routine::getId, Comparator.reverseOrder()));
        // The id tie-break keeps the order total if a person's own position ever equals a row's.
        placed.sort(Comparator.<Routine>comparingInt(r -> place.get(r.getId())).thenComparing(Routine::getId));
        List<Routine> ordered = new ArrayList<>(unplaced);
        ordered.addAll(placed);
        return ordered;
    }

    private List<Routine> listed(AccountAccess access, Person person) {
        return withCollections(routineRepository.findListedFor(person.getId(), access.accountId(),
                access.membersSeeEveryone()));
    }

    // ⚠️ Alternatives, planned sets, circuits and tags are read by the routines' ids, never left to their own
    // SUBSELECT: that repeats the whole search that found the routines inside each of them, which doubled what the
    // list costs the database (RoutineListQueryCostTest). The queries fill the collections of the routines given.
    List<Routine> withCollections(List<Routine> routines) {
        if (!routines.isEmpty()) {
            List<Long> ids = routines.stream().map(Routine::getId).toList();
            stepRepository.fetchAlternativesOf(ids);
            stepRepository.fetchPlannedSetsOf(ids);
            routineRepository.fetchCircuitsOf(ids);
            routineRepository.fetchTagsOf(ids);
        }
        return routines;
    }

    /**
     * Rewrites the person's whole arrangement: every routine in their list, family routines included,
     * in the order given, each position written to its one home. The list must name every one of them
     * exactly once: a partial list has no correct answer (the omitted routines would keep positions
     * that now collide), and renumbering around it is worse than refusing. IllegalArgumentException is
     * a 400, terminal, which is right for an online-gated write with no outbox behind it.
     *
     * <p>Every build sends the whole list it shows, and every build shows the server's list, so a build
     * from before family routines (which arranges the family routines it was sent, too) still matches.
     */
    public List<Routine> arrange(AccountAccess access, Person person, List<Long> ids) {
        List<Routine> listed = listed(access, person);
        Map<Long, Routine> byId = new HashMap<>();
        for (Routine routine : listed) {
            byId.put(routine.getId(), routine);
        }
        Set<Long> requested = new LinkedHashSet<>(ids);
        if (requested.size() != ids.size() || !requested.equals(byId.keySet())) {
            throw new IllegalArgumentException("That list of routines doesn't match this person's routines.");
        }

        Map<Long, RoutineListPosition> positions = positionsByRoutine(person);
        int position = 0;
        List<Routine> arranged = new ArrayList<>();
        for (Long routineId : ids) {
            Routine routine = byId.get(routineId);
            if (isOwn(routine, person)) {
                routine.setSortOrder(position);
            } else {
                RoutineListPosition row = positions.get(routineId);
                if (row == null) {
                    positionRepository.save(new RoutineListPosition(person.getId(), routineId, position));
                } else {
                    row.setSortOrder(position);
                }
            }
            position++;
            arranged.add(routine);
        }
        return arranged;
    }

    /**
     * Where a routine new to this person's list goes: on TOP (Nate, 2026-12-03), one below the head of
     * the WHOLE list -- their own routines and the family routines they have placed. Positions run
     * negative as routines are added: harmless, since nothing reads them but ORDER BY, and
     * {@link #arrange} renumbers from 0. Gaps after a delete are equally harmless.
     */
    public int topOf(Person person) {
        Integer ownHead = routineRepository.findFirstByPerson_IdAndProgramIdIsNullOrderBySortOrderAsc(person.getId())
                .map(Routine::getSortOrder)
                .orElse(null);
        Integer placedHead = positionRepository.findTopSortOrder(person.getId()).orElse(null);
        if (ownHead == null && placedHead == null) {
            return 0;
        }
        int head = ownHead == null ? placedHead : placedHead == null ? ownHead : Math.min(ownHead, placedHead);
        return head - 1;
    }

    /**
     * A routine just made Family goes on TOP of every other person's list in the household, like a
     * routine they had just made themselves. Its own person's place is its sort_order, unchanged.
     * Anyone who already has a row keeps it (a repeat save). One statement for the rows already
     * there; then two small reads per person for their head, bounded by the household's size.
     *
     * <p>A routine that lives inside a program is on nobody's list, so it has no place in one.
     */
    public void placeForHousehold(Routine routine) {
        if (routine.getProgramId() != null) {
            return;
        }
        Long ownerId = routine.getPerson().getId();
        Set<Long> alreadyPlaced = positionRepository.findByRoutineId(routine.getId()).stream()
                .map(RoutineListPosition::getPersonId)
                .collect(Collectors.toSet());
        for (Person other : personRepository.findByAccount_IdOrderByCreatedAtAscIdAsc(routine.getPerson().getAccount().getId())) {
            if (!other.getId().equals(ownerId) && !alreadyPlaced.contains(other.getId())) {
                positionRepository.save(new RoutineListPosition(other.getId(), routine.getId(), topOf(other)));
            }
        }
    }

    /** Where the routine sits in this person's list now, or null when they have no place for it yet. */
    Integer placeOf(Routine routine, Person person) {
        if (isOwn(routine, person)) {
            return routine.getSortOrder();
        }
        return rowOf(routine, person).map(RoutineListPosition::getSortOrder).orElse(null);
    }

    /**
     * The routine now belongs to {@code owner}, and nobody's list changes: the owner's place moves from
     * their row to the routine, and the person it was taken from keeps theirs as a row.
     */
    void changeOwner(Routine routine, Person owner) {
        Person before = routine.getPerson();
        if (before.getId().equals(owner.getId())) {
            return;
        }
        if (routine.getProgramId() != null) {
            routine.moveTo(owner, routine.getSortOrder());
            return;
        }
        int placeBefore = routine.getSortOrder();
        Integer place = placeOf(routine, owner);
        int ownersPlace = place == null ? topOf(owner) : place;
        rowOf(routine, owner).ifPresent(positionRepository::delete);
        routine.moveTo(owner, ownersPlace);
        rowOf(routine, before).ifPresentOrElse(row -> row.setSortOrder(placeBefore),
                () -> positionRepository.save(new RoutineListPosition(before.getId(), routine.getId(), placeBefore)));
    }

    private Optional<RoutineListPosition> rowOf(Routine routine, Person person) {
        return positionRepository.findByRoutineId(routine.getId()).stream()
                .filter(row -> row.getPersonId().equals(person.getId())).findFirst();
    }

    /**
     * Family switched off: nobody else sees the routine, so nobody else places it. Shared again later,
     * it lands on top again, like the first time. (Deleting a routine needs nothing: its rows cascade.)
     */
    public void forgetPlaces(Routine routine) {
        positionRepository.deleteByRoutineId(routine.getId());
    }

    /** Whether the routine is in its own person's list here, rather than somebody else's family routine. */
    static boolean isOwn(Routine routine, Person person) {
        return routine.getPerson().getId().equals(person.getId());
    }

    private Map<Long, RoutineListPosition> positionsByRoutine(Person person) {
        return positionRepository.findByPersonId(person.getId()).stream()
                .collect(Collectors.toMap(RoutineListPosition::getRoutineId, p -> p, (first, second) -> first));
    }
}
