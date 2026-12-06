package com.worktrac.backend.routine;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.account.EarlyAccessFeature;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseRepository;
import com.worktrac.backend.exercise.PersonExerciseService;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MemberPersonName;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class RoutineService {

    private final RoutineRepository routineRepository;
    private final ExerciseRepository exerciseRepository;
    private final PersonService personService;
    private final PersonExerciseService personExerciseService;
    private final QuotaService quotaService;
    private final AccountMembershipRepository membershipRepository;
    private final RoutineRunService routineRunService;
    private final RoutineStepTargetRepository targetRepository;
    private final AccountRepository accountRepository;
    private final RoutineListPositionRepository positionRepository;
    private final PersonRepository personRepository;
    private final Clock clock;

    public RoutineService(RoutineRepository routineRepository, ExerciseRepository exerciseRepository,
                           PersonService personService, PersonExerciseService personExerciseService,
                           QuotaService quotaService, AccountMembershipRepository membershipRepository,
                           RoutineRunService routineRunService, RoutineStepTargetRepository targetRepository,
                           AccountRepository accountRepository, RoutineListPositionRepository positionRepository,
                           PersonRepository personRepository, Clock clock) {
        this.positionRepository = positionRepository;
        this.personRepository = personRepository;
        this.targetRepository = targetRepository;
        this.accountRepository = accountRepository;
        this.routineRepository = routineRepository;
        this.exerciseRepository = exerciseRepository;
        this.personService = personService;
        this.personExerciseService = personExerciseService;
        this.quotaService = quotaService;
        this.membershipRepository = membershipRepository;
        this.routineRunService = routineRunService;
        this.clock = clock;
    }

    /**
     * The person's Routines list, in the person's own order, family routines mixed in wherever they
     * put them (phase 2a, Nate, Dec 6: one list, no Family group). Every step carries THIS person's
     * targets.
     */
    @Transactional(readOnly = true)
    public List<RoutineDto> list(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        List<Routine> routines = listedInOrder(access, person);

        // ⚠️ ONE lookup for every assigner's and creator's name, resolved BEFORE the mapping loop. Asking
        // per routine would be an N+1 on a list a client opens constantly -- the same rule
        // ExerciseAttributionResolver follows for the catalogue.
        //
        // Skipped entirely when nothing here was assigned and nothing is shared, which is most
        // households.
        Map<Long, String> nameByUserId = routines.stream().anyMatch(r -> r.getAssignedByUserId() != null || r.isFamily())
                ? membershipRepository.findPersonNamesByUser(access.accountId()).stream()
                        .collect(Collectors.toMap(MemberPersonName::userId, MemberPersonName::personName,
                                (first, second) -> first))
                : Map.of();

        // How often each has been done (phase 1d): one statement for the whole list, like the names.
        Map<Long, RoutineRunService.Tally> tallies = routines.isEmpty() ? Map.of() : routineRunService.tallies(person.getId());

        View view = viewFor(access, person, routines);
        return routines.stream()
                .map(routine -> toDto(routine, view,
                        routine.getAssignedByUserId() == null ? null : nameByUserId.get(routine.getAssignedByUserId()),
                        tallies.get(routine.getId()),
                        routine.getCreatedByUserId() == null ? null : nameByUserId.get(routine.getCreatedByUserId())))
                .toList();
    }

    @Transactional
    public RoutineDto create(AccountAccess access, Long personId, RoutineRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        quotaService.requireRoutineCapacity(access.accountId(), person.getId(),
                routineRepository.countByPerson_Id(person.getId()));
        Routine routine = new Routine(person, request.name().trim(), access.userId());
        routine.setSortOrder(firstSortOrder(person));
        if (Boolean.TRUE.equals(request.family())) {
            requireFamilyAllowed(access);
            routine.setFamily(true);
        }
        List<Exercise> exercises = resolveVisibleExercises(access.accountId(), request.exerciseIds());
        attachExercises(routine, exercises);
        favorite(person, exercises);
        // Saved first: a target names its step by id, which IDENTITY assigns on insert.
        routineRepository.saveAndFlush(routine);
        if (routine.isFamily()) {
            placeForHousehold(routine);
        }
        applyTargets(person, routine, request.exercises());
        return single(access, person, routine);
    }

    /**
     * Saves a routine from this person's list: the routine itself (name, steps, Family) when this login
     * may change it, and this person's own targets. A family routine the login may not change answers
     * 403 (the client offers only Your targets for it: {@link #saveTargets}).
     */
    @Transactional
    public RoutineDto update(AccountAccess access, Long personId, Long routineId, RoutineRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        requireMayChange(access, routine, true);
        if (request.family() != null && request.family() != routine.isFamily()) {
            if (request.family()) {
                requireFamilyAllowed(access);
                // Newly shared: on top of everyone else's list, like a routine they just made.
                placeForHousehold(routine);
            } else {
                // Nobody else sees it now, so nobody else places it. Shared again later, it lands on
                // top again, like the first time.
                positionRepository.deleteByRoutineId(routine.getId());
            }
            routine.setFamily(request.family());
        }
        routine.setName(request.name().trim());
        List<Exercise> exercises = resolveVisibleExercises(access.accountId(), request.exerciseIds());
        keepSteps(routine, request.exercises(), exercises);
        favorite(person, exercises);
        routineRepository.saveAndFlush(routine);
        applyTargets(person, routine, request.exercises());
        return single(access, person, routine);
    }

    /**
     * "Your targets" (phase 2a): this person's own weight and reps for each step, and nothing else. What
     * anyone who can log for the person may change on any routine in their list, family routines they
     * don't manage included.
     */
    @Transactional
    public RoutineDto saveTargets(AccountAccess access, Long personId, Long routineId, RoutineTargetsRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        Map<Long, RoutineTargetsRequest.StepTarget> byStep = new HashMap<>();
        for (RoutineTargetsRequest.StepTarget target : request.targets()) {
            byStep.putIfAbsent(target.stepId(), target);
        }
        List<TargetValues> values = new ArrayList<>();
        for (RoutineExercise step : routine.getExercises()) {
            RoutineTargetsRequest.StepTarget t = byStep.get(step.getId());
            values.add(t == null ? TargetValues.NONE
                    : TargetValues.of(t.targetWeight(), t.targetReps(), t.targetUnit()));
        }
        writeTargets(person.getId(), routine, values);
        return single(access, person, routine);
    }

    @Transactional
    public void delete(AccountAccess access, Long personId, Long routineId) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        requireMayChange(access, routine, false);
        routineRepository.delete(routine);
    }

    @Transactional
    public List<RoutineDto> copy(AccountAccess access, Long personId, Long routineId, CopyRoutineRequest request) {
        Person sourcePerson = personService.requireVisiblePerson(personId, access);
        Routine source = requireVisibleRoutine(access, sourcePerson, routineId);

        // Exercise visibility is account-scoped, not person-scoped, so resolve it once
        // and reuse the same list for every target person instead of re-validating per target.
        List<Exercise> exercises = resolveVisibleExercises(access.accountId(),
                source.getExercises().stream().map(re -> re.getExercise().getId()).toList());

        // The targets as the source person sees them (their own, or on a family routine the creator's
        // reps), position by position: what a copy carries unless its new person has their own.
        View sourceView = viewFor(access, sourcePerson, List.of(source));
        List<RoutineExerciseDto> sourceSteps = steps(source, sourceView);

        List<RoutineDto> copies = new ArrayList<>();
        for (Long targetPersonId : request.targetPersonIds()) {
            Person target = personService.requireWritablePerson(targetPersonId, access);
            // A copy into a list that already shows the original -- its own person's, or anyone's when it
            // is a Family routine -- is a second copy to change, so it is named apart from the original.
            // Into anyone else's the name is kept: it is their first.
            boolean alreadyListed = target.getId().equals(source.getPerson().getId())
                    || (source.isFamily() && access.membersSeeEveryone());
            String name = alreadyListed
                    ? copyName(source.getName(), routineRepository.findListedFor(target.getId(), access.accountId(),
                            access.membersSeeEveryone()).stream().map(Routine::getName).toList())
                    : source.getName();
            // Never Family: a copy, of a family routine too, is a normal one-person routine of its own.
            Routine copy = new Routine(target, name, access.userId());
            // The target's head, not the source's position -- a copy (or a trainer's assigned
            // program) is new to the list it arrives in, so it goes on top like any new routine.
            // Re-read per target because each one has its own numbering, and because copying to
            // the same person twice must not reuse a position.
            copy.setSortOrder(firstSortOrder(target));
            attachExercises(copy, exercises);

            // ⚠️ PROVENANCE, RATHER THAN A SECOND "assign" OPERATION. Copying a routine onto
            // somebody else and assigning a program to a client are the same act; only the
            // vocabulary differs. A parallel assign() would have been a second way to do an
            // existing job -- exactly what resilience.md's mechanism table exists to prevent --
            // and the two would have drifted on ordering, favouriting and exercise visibility.
            //
            // Stamped only when the copy lands on somebody ELSE. A person duplicating their own
            // routine has not been assigned anything, and recording otherwise would have their own
            // Routines list claim a trainer put it there.
            if (!access.isSelf(target.getId())) {
                copy.markAssignedBy(access.userId(), clock.instant());
            }
            routineRepository.saveAndFlush(copy);
            copyTargets(source, sourceSteps, target, copy);

            copies.add(single(access, target, copy));
            favorite(target, exercises);
        }
        return copies;
    }

    // RoutineRequest's limit and the column's (NVARCHAR(200)).
    static final int NAME_MAX = 200;

    private static final Pattern COPY_SUFFIX = Pattern.compile("^(.+?) \\(copy(?: (\\d+))?\\)$");

    // The way file copies are named: "Push Day (copy)", then "Push Day (copy 2)", "(copy 3)", the
    // first one the person doesn't already have. A copy of a copy counts on from the original's name
    // instead of stacking ("Push Day (copy) (copy)"). Names are compared ignoring case, as SQL
    // Server compares them. A name near the limit gives up its end, never the "(copy N)".
    static String copyName(String name, List<String> taken) {
        Matcher suffix = COPY_SUFFIX.matcher(name);
        String base = suffix.matches() ? suffix.group(1) : name;
        Set<String> takenLower = taken.stream().map(n -> n.toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
        for (int n = 1; ; n++) {
            String tail = n == 1 ? " (copy)" : " (copy " + n + ")";
            String head = base.length() + tail.length() > NAME_MAX
                    ? base.substring(0, NAME_MAX - tail.length()).stripTrailing()
                    : base;
            String candidate = head + tail;
            if (!takenLower.contains(candidate.toLowerCase(Locale.ROOT))) {
                return candidate;
            }
        }
    }

    // Rewrites the person's whole arrangement in one shot: every routine in their list, family
    // routines included, in the order given (phase 2a: one list, Nate, Dec 6). The request must name
    // every one of them exactly once: a partial list has no correct answer (the omitted routines
    // would keep positions that now collide), and silently renumbering around it is worse than
    // refusing. IllegalArgumentException is a 400, which is terminal -- correct here, since this is
    // an online-gated write with no outbox behind it to retry.
    //
    // Each position goes to its one home: the routine's own sort_order for a routine that is this
    // person's, this person's routine_list_positions row for a family routine somebody else made.
    // Every build sends the whole list it shows, and every build shows the server's list, so a build
    // from before family routines (which arranged the family routines it was sent, too) still matches.
    @Transactional
    public List<RoutineDto> reorder(AccountAccess access, Long personId, ReorderRoutinesRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        List<Routine> listed = routineRepository.findListedFor(person.getId(), access.accountId(),
                access.membersSeeEveryone());

        Map<Long, Routine> byId = new HashMap<>();
        for (Routine routine : listed) {
            byId.put(routine.getId(), routine);
        }
        List<Long> ids = request.routineIds();
        Set<Long> requested = new LinkedHashSet<>(ids);
        if (requested.size() != ids.size() || !requested.equals(byId.keySet())) {
            throw new IllegalArgumentException("That list of routines doesn't match this person's routines.");
        }

        Map<Long, RoutineListPosition> positions = positionsByRoutine(person);
        int position = 0;
        List<Routine> reordered = new ArrayList<>();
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
            reordered.add(routine);
        }
        View view = viewFor(access, person, reordered);
        return reordered.stream().map(r -> toDto(r, view, null, null, null)).toList();
    }

    // ── One list, each person's own order (phase 2a) ───────────────────────────────────────────

    /**
     * Everything on the person's list in their order. A routine's place is the routine's own
     * sort_order when it is theirs, and their routine_list_positions row when it is a family routine
     * somebody else made (V140). A family routine they have no row for yet (they joined the household
     * after it was shared) sits at the top, newest first, until they arrange their list.
     */
    private List<Routine> listedInOrder(AccountAccess access, Person person) {
        List<Routine> listed = routineRepository.findListedFor(person.getId(), access.accountId(),
                access.membersSeeEveryone());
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

    private static boolean isOwn(Routine routine, Person person) {
        return routine.getPerson().getId().equals(person.getId());
    }

    private Map<Long, RoutineListPosition> positionsByRoutine(Person person) {
        return positionRepository.findByPersonId(person.getId()).stream()
                .collect(Collectors.toMap(RoutineListPosition::getRoutineId, p -> p, (first, second) -> first));
    }

    /**
     * A routine just made Family goes on TOP of every other person's list in the household, like a
     * routine they had just made themselves (create's rule). Its own person's place is the routine's
     * sort_order, unchanged. Anyone who already has a row keeps it (a repeat save).
     */
    private void placeForHousehold(Routine routine) {
        Long ownerId = routine.getPerson().getId();
        for (Person other : personRepository.findByAccount_IdOrderByCreatedAtAsc(routine.getPerson().getAccount().getId())) {
            if (other.getId().equals(ownerId)) {
                continue;
            }
            boolean hasRow = positionRepository.findByPersonId(other.getId()).stream()
                    .anyMatch(p -> p.getRoutineId().equals(routine.getId()));
            if (!hasRow) {
                positionRepository.save(new RoutineListPosition(other.getId(), routine.getId(), firstSortOrder(other)));
            }
        }
    }

    // A new routine goes to the TOP of the person's list (Nate, 2026-12-03): the one just built is
    // the one about to be used, and the Log picker's quick-start block shows only the first few, so
    // at the bottom it was out of sight there until reordered. One below the current head -- the
    // head of the WHOLE list, the person's own routines and the family routines they have placed
    // (V140) -- so positions run negative as routines are added: harmless, since nothing reads them
    // but ORDER BY, and reorder renumbers from 0 whenever the person arranges the list. Gaps after a
    // delete are equally harmless.
    private int firstSortOrder(Person person) {
        Integer ownHead = routineRepository.findFirstByPerson_IdOrderBySortOrderAsc(person.getId())
                .map(Routine::getSortOrder)
                .orElse(null);
        Integer placedHead = positionRepository.findTopSortOrder(person.getId()).orElse(null);
        if (ownHead == null && placedHead == null) {
            return 0;
        }
        int head = ownHead == null ? placedHead : placedHead == null ? ownHead : Math.min(ownHead, placedHead);
        return head - 1;
    }

    // An exercise placed in a routine auto-favorites for that routine's person, so it shows in
    // their Log picker without a separate favoriting step (matches the V24 backfill).
    private void favorite(Person person, List<Exercise> exercises) {
        exercises.forEach(exercise -> personExerciseService.ensureFavorite(person, exercise));
    }

    // ONE query for the whole list, not one per id. This used to loop findById, so a routine
    // request carrying N exercise ids issued N selects inside a single transaction -- and with no
    // cap on the list (now @Size(max = 100) on RoutineRequest) that was an easy way for one
    // authenticated request to hold a connection from a pool of 10 while it ran thousands of
    // statements. A saturated pool makes every OTHER household's requests queue past the client's
    // 15s abort, which an aborted fetch reports as lie-fi -- so one abuser degraded everyone.
    //
    // Semantics are deliberately unchanged: any id that is unknown OR belongs to another account
    // is still an indistinguishable 404, and the caller's ORDER is preserved (it defines the order
    // a routine is stepped through), which is why this maps over the requested ids rather than
    // returning whatever order the database handed back.
    private List<Exercise> resolveVisibleExercises(Long accountId, List<Long> exerciseIds) {
        Map<Long, Exercise> visibleById = new HashMap<>();
        for (Exercise exercise : exerciseRepository.findAllById(exerciseIds)) {
            if (exercise.isGlobal() || exercise.getAccount().getId().equals(accountId)) {
                visibleById.put(exercise.getId(), exercise);
            }
        }
        List<Exercise> resolved = new ArrayList<>();
        for (Long exerciseId : exerciseIds) {
            Exercise exercise = visibleById.get(exerciseId);
            if (exercise == null) {
                throw new NotFoundException("We couldn't find that exercise.");
            }
            resolved.add(exercise);
        }
        return resolved;
    }

    /**
     * Rewrites a routine's steps from an edit, keeping each existing step's row -- and so its id --
     * rather than rebuilding them all (phase 1d). Sets logged at a step, the routine's report and
     * (from phase 2) each person's targets hang off that id, so reordering, renaming or adding a step
     * must not give the others new ones. It used to clear and rebuild by position.
     *
     * <p>A requested row is matched to an existing step by its {@code id}. A row with no id -- a step
     * added in this edit, or every row from a build that predates step ids -- takes the first
     * still-unclaimed step of the same exercise, in order, so an older build saving a routine keeps
     * its steps' identities too. An id that is not one of this routine's steps, or names a step of a
     * different exercise, is a new step: never a 400, which a stale draft would otherwise hit.
     * Steps nobody claimed are removed (orphanRemoval); the sets logged at them keep their history.
     *
     * <p>The targets in the request are the person's own, and are written after this, by position,
     * onto the steps it leaves ({@link #applyTargets}).
     */
    private void keepSteps(Routine routine, List<RoutineExerciseRequest> requested, List<Exercise> exercises) {
        List<RoutineExercise> existing = new ArrayList<>(routine.getExercises());
        Map<Long, RoutineExercise> unclaimedById = new HashMap<>();
        for (RoutineExercise step : existing) {
            unclaimedById.put(step.getId(), step);
        }

        List<RoutineExercise> ordered = new ArrayList<>();
        // Ids first, so a row that names its step is never beaten to it by an id-less row of the same
        // exercise earlier in the list.
        RoutineExercise[] chosen = new RoutineExercise[requested.size()];
        for (int i = 0; i < requested.size(); i++) {
            Long id = requested.get(i).id();
            RoutineExercise step = id == null ? null : unclaimedById.get(id);
            if (step != null && step.getExercise().getId().equals(exercises.get(i).getId())) {
                chosen[i] = step;
                unclaimedById.remove(id);
            }
        }
        for (int i = 0; i < requested.size(); i++) {
            if (chosen[i] == null && requested.get(i).id() == null) {
                Long exerciseId = exercises.get(i).getId();
                for (RoutineExercise step : existing) {
                    if (unclaimedById.containsKey(step.getId()) && step.getExercise().getId().equals(exerciseId)) {
                        chosen[i] = step;
                        unclaimedById.remove(step.getId());
                        break;
                    }
                }
            }
            RoutineExercise step = chosen[i] != null ? chosen[i] : new RoutineExercise(routine, exercises.get(i), i);
            step.setSortOrder(i);
            ordered.add(step);
        }

        // Remove only what nobody claimed, and add only what is new: taking a kept step out of the
        // collection and putting it back would let orphanRemoval delete it.
        routine.getExercises().removeIf(step -> unclaimedById.containsKey(step.getId()));
        for (RoutineExercise step : ordered) {
            if (step.getId() == null) {
                routine.getExercises().add(step);
            }
        }
        routine.getExercises().sort(java.util.Comparator.comparingInt(RoutineExercise::getSortOrder));
    }

    private void attachExercises(Routine routine, List<Exercise> exercises) {
        int order = 0;
        for (Exercise exercise : exercises) {
            routine.getExercises().add(new RoutineExercise(routine, exercise, order++));
        }
    }

    // ── Family routines and everyone's own targets (phase 2a) ──────────────────────────────────

    /**
     * What one person's view of some routines needs, loaded up front in a fixed number of statements:
     * their own targets, the creators' targets on family routines (where an unset target takes its
     * reps from), and whether this login may write the person at all.
     */
    private record View(Person person, AccountAccess access, boolean mayWritePerson,
                        Map<Long, RoutineStepTarget> own, Map<Long, RoutineStepTarget> creators) {
    }

    private View viewFor(AccountAccess access, Person person, Collection<Routine> routines) {
        Map<Long, RoutineStepTarget> own = new HashMap<>();
        Map<Long, RoutineStepTarget> creators = new HashMap<>();
        if (!routines.isEmpty()) {
            for (RoutineStepTarget target : targetRepository.findByPersonId(person.getId())) {
                own.put(target.getStepId(), target);
            }
            // Only needed for a family routine somebody else made, and then for the whole household in
            // one statement rather than per routine.
            boolean othersFamily = routines.stream()
                    .anyMatch(r -> r.isFamily() && !r.getPerson().getId().equals(person.getId()));
            if (othersFamily) {
                for (RoutineStepTarget target : targetRepository.findFamilyRoutineOwnersTargets(access.accountId())) {
                    creators.put(target.getStepId(), target);
                }
            }
        }
        return new View(person, access, personService.mayWrite(person, access), own, creators);
    }

    private List<RoutineExerciseDto> steps(Routine routine, View view) {
        boolean someoneElses = routine.isFamily() && !routine.getPerson().getId().equals(view.person().getId());
        return routine.getExercises().stream()
                .map(step -> RoutineExerciseDto.from(step, view.own().get(step.getId()),
                        someoneElses ? view.creators().get(step.getId()) : null))
                .toList();
    }

    private RoutineDto toDto(Routine routine, View view, String assignedByName, RoutineRunService.Tally tally,
                             String managedByName) {
        return RoutineDto.from(routine, steps(routine, view), assignedByName, tally,
                view.mayWritePerson() && mayChange(view.access(), routine), managedByName);
    }

    // A routine just written, as the person it was written for sees it. Names and tallies are left out:
    // the client refetches the list after every write (RoutineDto).
    private RoutineDto single(AccountAccess access, Person person, Routine routine) {
        return toDto(routine, viewFor(access, person, List.of(routine)), null, null, null);
    }

    /**
     * Whether this login may change the routine itself: its name, steps, Family switch, or delete it.
     * A routine in a person's own list is theirs (the person guard has already decided). A Family
     * routine is changed under the shared-resource rule, as a household's own exercises are: whoever
     * made it, the owner and Trusted logins (EDIT_ANY_SHARED_RESOURCE) -- and whoever may write the
     * person it belongs to, so a routine somebody made in your list stays yours to change. Everyone
     * else changes only their own targets.
     */
    private boolean mayChange(AccountAccess access, Routine routine) {
        return !routine.isFamily()
                || access.mayEditSharedResource(routine.getCreatedByUserId())
                || personService.mayWrite(routine.getPerson(), access);
    }

    private void requireMayChange(AccountAccess access, Routine routine, boolean saving) {
        if (!mayChange(access, routine)) {
            // 403, not 404: the routine is on this person's list, so "not found" would be a lie the
            // screen contradicts (backend-core.md). The client doesn't offer what this refuses.
            throw new ForbiddenException(saving
                    ? "Only whoever manages this family routine can change its steps. You can change your own targets."
                    : "Only whoever manages this family routine can delete it.");
        }
    }

    // A routine on this person's list: their own, or a Family routine in their household where
    // everyone can see each other. Anything else is a 404, exactly as before.
    private Routine requireVisibleRoutine(AccountAccess access, Person person, Long routineId) {
        return routineRepository.findVisibleTo(routineId, person.getId(), access.accountId(), access.membersSeeEveryone())
                .orElseThrow(() -> new NotFoundException("We couldn't find that routine."));
    }

    /**
     * The server's gate for turning Family on. The app hides the switch in both cases; this is what
     * holds when it is reached anyway. 409, not 403: nothing about who is asking would change the
     * answer, the household would have to.
     *
     * <ul>
     *   <li>Where members can't see each other (a Pro practice), nothing is shared: the plan's
     *       "where clients can't see each other, family routines aren't offered".</li>
     *   <li>Before release, only households switched on from the admin portal (early access).</li>
     * </ul>
     */
    private void requireFamilyAllowed(AccountAccess access) {
        if (!access.membersSeeEveryone()) {
            throw new ConflictException("Family routines aren't available where people can't see each other's training.");
        }
        Account account = accountRepository.findById(access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that household."));
        if (!account.hasEarlyAccess(EarlyAccessFeature.FAMILY_ROUTINES)) {
            throw new ConflictException("Family routines aren't switched on for this household yet.");
        }
    }

    /** A target as written: a weight with its unit, reps, or nothing. */
    private record TargetValues(BigDecimal weight, Integer reps, String unit) {
        static final TargetValues NONE = new TargetValues(null, null, null);

        static TargetValues of(BigDecimal weight, Integer reps, String unit) {
            // A weight with no unit can't be read, so it is no weight (RoutineExerciseRequest.hasWeightTarget).
            BigDecimal w = weight != null && unit != null ? weight : null;
            return new TargetValues(w, reps, w == null ? null : unit);
        }

        boolean isEmpty() {
            return weight == null && reps == null;
        }
    }

    /**
     * Writes this person's own targets from a create or save, by POSITION: the request's rows and the
     * routine's steps are in the same order once {@link #keepSteps} has run.
     *
     * <p>⚠️ By position, not by exercise id: the same exercise may appear twice in one routine (a top
     * set and a back-off set), and matching by id would give both the first one's target.
     */
    private void applyTargets(Person person, Routine routine, List<RoutineExerciseRequest> rows) {
        List<TargetValues> values = new ArrayList<>();
        for (int i = 0; i < routine.getExercises().size(); i++) {
            RoutineExerciseRequest row = i < rows.size() ? rows.get(i) : null;
            values.add(row == null ? TargetValues.NONE
                    : TargetValues.of(row.targetWeight(), row.targetReps(), row.targetUnit()));
        }
        writeTargets(person.getId(), routine, values);
    }

    /**
     * One person's targets on one routine become exactly {@code values} (one per step, in step order):
     * a row is added or changed where there is a target and removed where there is none. Nobody
     * else's targets are touched.
     */
    private void writeTargets(Long personId, Routine routine, List<TargetValues> values) {
        Map<Long, RoutineStepTarget> existing = new HashMap<>();
        for (RoutineStepTarget target : targetRepository.findForRoutine(personId, routine.getId())) {
            existing.put(target.getStepId(), target);
        }
        List<RoutineExercise> steps = routine.getExercises();
        for (int i = 0; i < steps.size(); i++) {
            Long stepId = steps.get(i).getId();
            TargetValues value = i < values.size() ? values.get(i) : TargetValues.NONE;
            RoutineStepTarget row = existing.get(stepId);
            if (value.isEmpty()) {
                if (row != null) {
                    targetRepository.delete(row);
                }
            } else {
                if (row == null) {
                    row = new RoutineStepTarget(stepId, personId);
                }
                row.set(value.weight(), value.reps(), value.unit());
                targetRepository.save(row);
            }
        }
    }

    /**
     * A copy carries targets: copying is how a trainer assigns a program, and a template whose numbers
     * didn't travel would arrive as a bare list of names. For each step the new person's OWN target on
     * the original wins (somebody copying a family routine keeps their numbers, never a parent's);
     * otherwise the targets as the original's person saw them. By position, as everywhere.
     */
    private void copyTargets(Routine source, List<RoutineExerciseDto> sourceSteps, Person target, Routine copy) {
        Map<Long, RoutineStepTarget> theirs = new HashMap<>();
        if (!target.getId().equals(source.getPerson().getId()) && source.isFamily()) {
            for (RoutineStepTarget t : targetRepository.findForRoutine(target.getId(), source.getId())) {
                theirs.put(t.getStepId(), t);
            }
        }
        List<TargetValues> values = new ArrayList<>();
        for (int i = 0; i < copy.getExercises().size(); i++) {
            Long sourceStepId = i < source.getExercises().size() ? source.getExercises().get(i).getId() : null;
            RoutineStepTarget own = sourceStepId == null ? null : theirs.get(sourceStepId);
            if (own != null && !own.isEmpty()) {
                values.add(TargetValues.of(own.getTargetWeight(), own.getTargetReps(), own.getTargetUnit()));
            } else if (i < sourceSteps.size()) {
                RoutineExerciseDto step = sourceSteps.get(i);
                values.add(TargetValues.of(step.targetWeight(), step.targetReps(), step.targetUnit()));
            } else {
                values.add(TargetValues.NONE);
            }
        }
        writeTargets(target.getId(), copy, values);
    }
}
