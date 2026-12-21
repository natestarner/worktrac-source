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
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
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
    private final RoutineTargets targets;
    private final AccountRepository accountRepository;
    private final RoutineListOrder listOrder;
    private final Clock clock;

    public RoutineService(RoutineRepository routineRepository, ExerciseRepository exerciseRepository,
                           PersonService personService, PersonExerciseService personExerciseService,
                           QuotaService quotaService, AccountMembershipRepository membershipRepository,
                           RoutineRunService routineRunService, RoutineTargets targets,
                           AccountRepository accountRepository, RoutineListOrder listOrder, Clock clock) {
        this.listOrder = listOrder;
        this.targets = targets;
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
        List<Routine> routines = listOrder.listFor(access, person);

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
        Map<Long, RoutineRunService.Tally> tallies = routines.isEmpty()
                ? Map.of()
                : routineRunService.tallies(person.getId(), access.accountId());

        View view = viewFor(access, person, routines);
        return routines.stream()
                .map(routine -> toDto(routine, view,
                        routine.getAssignedByUserId() == null ? null : nameByUserId.get(routine.getAssignedByUserId()),
                        tallies.get(routine.getId()),
                        routine.getCreatedByUserId() == null ? null : nameByUserId.get(routine.getCreatedByUserId())))
                .toList();
    }

    @Transactional
    public RoutineDto create(AccountAccess access, Long personId, RoutineRequest sent) {
        RoutineRequest request = sent.inSectionOrder();
        Person person = personService.requireWritablePerson(personId, access);
        quotaService.requireRoutineCapacity(access.accountId(), person.getId(),
                routineRepository.countByPerson_Id(person.getId()));
        Routine routine = new Routine(person, request.name().trim(), access.userId());
        routine.setSortOrder(listOrder.topOf(person));
        if (Boolean.TRUE.equals(request.family())) {
            requireFamilyAllowed(access);
            routine.setFamily(true);
        }
        if (Routine.TIMED.equals(request.routineType())) {
            requireTimedAllowed(access);
            routine.setRoutineType(Routine.TIMED);
        }
        List<Exercise> exercises = resolveVisibleExercises(access.accountId(), request.exerciseIds());
        attachExercises(routine, exercises);
        writeStepSettings(routine, request);
        writeRoundsAndSections(access, routine, request);
        favorite(person, exercises);
        // Saved first: a target names its step by id, which IDENTITY assigns on insert.
        routineRepository.saveAndFlush(routine);
        if (routine.isFamily()) {
            listOrder.placeForHousehold(routine);
        }
        targets.writeFromRows(person, routine, request.exercises());
        return single(access, person, routine);
    }

    /**
     * Saves a routine from this person's list: the routine itself (name, steps, Family) when this login
     * may change it, and this person's own targets. A family routine the login may not change answers
     * 403 (the client offers only Your targets for it: {@link #saveTargets}).
     */
    @Transactional
    public RoutineDto update(AccountAccess access, Long personId, Long routineId, RoutineRequest sent) {
        RoutineRequest request = sent.inSectionOrder();
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        requireMayChange(access, routine, true);
        String contentBefore = contentOf(routine);
        if (request.family() != null && request.family() != routine.isFamily()) {
            if (request.family()) {
                requireFamilyAllowed(access);
                // Newly shared: on top of everyone else's list, like a routine they just made.
                listOrder.placeForHousehold(routine);
            } else {
                listOrder.forgetPlaces(routine);
            }
            routine.setFamily(request.family());
        }
        // Null is an older build: the type stays what it is (RoutineRequest#routineType). Turning Timed
        // on is the gated direction; keeping it, or turning it off, never is.
        if (request.routineType() != null && !request.routineType().equals(routine.getRoutineType())) {
            if (Routine.TIMED.equals(request.routineType())) {
                requireTimedAllowed(access);
            }
            routine.setRoutineType(request.routineType());
        }
        routine.setName(request.name().trim());
        List<Exercise> exercises = resolveVisibleExercises(access.accountId(), request.exerciseIds());
        boolean hadRoundsOrSections = usesRoundsOrSections(routine);
        keepSteps(routine, request.exercises(), exercises);
        writeStepSettings(routine, request);
        writeRoundsAndSections(access, routine, request, hadRoundsOrSections);
        favorite(person, exercises);
        // A new version only when what a copy would show changed (V153): not the Family switch,
        // not targets. A save that changed nothing is not an update for anyone who added it.
        if (!contentBefore.equals(contentOf(routine))) {
            routine.markContentChanged();
        }
        routineRepository.saveAndFlush(routine);
        targets.writeFromRows(person, routine, request.exercises());
        return single(access, person, routine);
    }

    /**
     * What a copy of this routine carries, as one comparable string: name, type, rounds and the rest
     * between them, and each step's exercise, section and settings, in order. Never targets (each
     * person's own) and never the Family switch (a copy is never Family).
     */
    static String contentOf(Routine routine) {
        StringBuilder out = new StringBuilder()
                .append(routine.getName()).append('|').append(routine.getRoutineType()).append('|')
                .append(routine.getRounds()).append('|').append(routine.getRoundRestSeconds()).append('|')
                .append(routine.isRoundRestUntilReady());
        for (RoutineExercise step : routine.getExercises()) {
            StepSettings settings = step.getSettings();
            out.append("|").append(step.getId()).append(':').append(step.getExercise().getId())
                    .append(':').append(step.getSection()).append(':').append(settings.stepMode())
                    .append(':').append(settings.durationSeconds()).append(':').append(settings.restAfterSeconds())
                    .append(':').append(settings.note());
        }
        return out.toString();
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
        targets.writeFromRequest(person, routine, request);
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
            //
            // ⚠️ The copy keeps who MADE the routine (the source's creator stamp, not the login copying
            // it) and, for a copy of a copy that came from a link or Explore, where that came from.
            // Only routines you made yourself can be shared (Nate, Dec 20, Duet loop 2 round 1), and
            // with the copier stamped as maker, Copy to would launder anyone's routine into a
            // shareable one: a client copying their trainer's program, or "Shared by Fran" on a copy
            // of Pat's. Who may CHANGE the copy is unaffected: it is on the target's own list, and
            // whoever may write that person may change it (mayChange).
            Routine copy = new Routine(target, name, source.getCreatedByUserId());
            if (source.getSourceRoutineId() != null) {
                copy.markCopiedFrom(source.getSourceRoutineId(), source.getSourceName(),
                        source.getSourceVersion() == null ? 1 : source.getSourceVersion());
            }
            // A copy keeps what kind of routine it is and every step's settings (the plan: "Copying a
            // timed routine, to yourself or anyone, keeps every step setting"). Not gated: copying
            // turns nothing on that the original didn't already have.
            copy.setRoutineType(source.getRoutineType());
            // The target's head, not the source's position -- a copy (or a trainer's assigned
            // program) is new to the list it arrives in, so it goes on top like any new routine.
            // Re-read per target because each one has its own numbering, and because copying to
            // the same person twice must not reuse a position.
            copy.setSortOrder(listOrder.topOf(target));
            attachExercises(copy, exercises);
            for (int i = 0; i < copy.getExercises().size() && i < source.getExercises().size(); i++) {
                copy.getExercises().get(i).setSettings(source.getExercises().get(i).getSettings());
                copy.getExercises().get(i).setSection(source.getExercises().get(i).getSection());
            }
            copy.setRounds(source.getRounds());
            copy.setRoundRestSeconds(source.getRoundRestSeconds());
            copy.setRoundRestUntilReady(source.isRoundRestUntilReady());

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
            targets.copyOnto(source, sourceSteps, target, copy);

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

    // Rewrites the person's whole arrangement in one shot, family routines included
    // (RoutineListOrder#arrange: the whole list or a 400).
    @Transactional
    public List<RoutineDto> reorder(AccountAccess access, Long personId, ReorderRoutinesRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        List<Routine> arranged = listOrder.arrange(access, person, request.routineIds());
        View view = viewFor(access, person, arranged);
        return arranged.stream().map(r -> toDto(r, view, null, null, null)).toList();
    }

    // An exercise placed in a routine auto-favorites for that routine's person, so it shows in
    // their Log picker without a separate favoriting step (matches the V24 backfill).
    void favorite(Person person, List<Exercise> exercises) {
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
     * onto the steps it leaves ({@link RoutineTargets#writeFromRows}).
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
        routine.getExercises().sort(Comparator.comparingInt(RoutineExercise::getSortOrder));
    }

    /**
     * The steps' shared settings from a create or save, by POSITION (the request's rows and the steps are
     * in the same order once {@link #keepSteps} has run), like the targets.
     *
     * <p>⚠️ Only when the request carries a routine type. A request without one comes from an app build
     * that predates timed routines and cannot express these: writing its rows' (absent) settings would
     * wipe every time, rest and note on the routine whenever an older build renamed or reordered it. So
     * each step it keeps keeps its settings, and a step it adds has none (the app gives it a default).
     * This is closed PR 679's idea, made simpler by stable step ids: keepSteps already keeps each row.
     */
    private void writeStepSettings(Routine routine, RoutineRequest request) {
        if (!request.sendsStepSettings()) {
            return;
        }
        List<RoutineExercise> steps = routine.getExercises();
        for (int i = 0; i < steps.size(); i++) {
            RoutineExerciseRequest row = i < request.exercises().size() ? request.exercises().get(i) : null;
            steps.get(i).setSettings(row == null ? StepSettings.NONE : row.settings());
        }
    }

    /**
     * Rounds, the rest between them and each step's section (V147), from a create or save. Each part a
     * request leaves out (a build from before rounds) keeps what the routine and its kept steps have.
     * Sections are by POSITION, like the settings: {@link RoutineRequest#inSectionOrder} has already put
     * the rows, and so the steps, in section order.
     *
     * <p>Starting to use rounds or sections is gated on early access to timed routines (the hand-off:
     * no new flag), for standard and timed routines alike; a routine that already uses them keeps them
     * whatever the household now has, so a shared family routine keeps working for everyone.
     */
    private void writeRoundsAndSections(AccountAccess access, Routine routine, RoutineRequest request) {
        writeRoundsAndSections(access, routine, request, false);
    }

    private void writeRoundsAndSections(AccountAccess access, Routine routine, RoutineRequest request,
                                        boolean hadRoundsOrSections) {
        if (request.rounds() != null) {
            routine.setRounds(request.rounds());
        }
        if (request.roundRestSeconds() != null) {
            routine.setRoundRestSeconds(request.roundRestSeconds());
        }
        if (request.roundRestUntilReady() != null) {
            routine.setRoundRestUntilReady(request.roundRestUntilReady());
        }
        if (request.sendsSections()) {
            List<RoutineExercise> steps = routine.getExercises();
            for (int i = 0; i < steps.size() && i < request.exercises().size(); i++) {
                steps.get(i).setSection(request.exercises().get(i).section());
            }
        }
        if (!hadRoundsOrSections && usesRoundsOrSections(routine)) {
            requireRoundsAllowed(access);
        }
    }

    private static boolean usesRoundsOrSections(Routine routine) {
        return routine.getRounds() > 1
                || routine.getExercises().stream().anyMatch(step -> !RoutineExercise.MAIN.equals(step.getSection()));
    }

    private void requireRoundsAllowed(AccountAccess access) {
        Account account = accountRepository.findById(access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that household."));
        if (!account.hasEarlyAccess(EarlyAccessFeature.TIMED_ROUTINES)) {
            throw new ConflictException("Rounds, warm-ups and cool-downs aren't switched on for this household yet.");
        }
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
            own = targets.ownByStep(person.getId());
            // Only needed for a family routine somebody else made, and then for the whole household in
            // one statement rather than per routine.
            boolean othersFamily = routines.stream()
                    .anyMatch(r -> r.isFamily() && !RoutineListOrder.isOwn(r, person));
            if (othersFamily) {
                creators = targets.familyCreatorsByStep(access.accountId());
            }
        }
        return new View(person, access, personService.mayWrite(person, access), own, creators);
    }

    private List<RoutineExerciseDto> steps(Routine routine, View view) {
        boolean someoneElses = routine.isFamily() && !RoutineListOrder.isOwn(routine, view.person());
        return routine.getExercises().stream()
                .map(step -> RoutineExerciseDto.from(step, view.own().get(step.getId()),
                        someoneElses ? view.creators().get(step.getId()) : null))
                .toList();
    }

    private RoutineDto toDto(Routine routine, View view, String assignedByName, RoutineRunService.Tally tally,
                             String managedByName) {
        return RoutineDto.from(routine, steps(routine, view), assignedByName, tally,
                view.mayWritePerson() && mayChange(view.access(), routine), managedByName,
                routine.getCreatedByUserId() != null
                        && routine.getCreatedByUserId().equals(view.access().userId()),
                view.access().membersSeeEveryone(),
                mayShare(view.access(), routine));
    }

    // A routine just written, as the person it was written for sees it. Names and tallies are left out:
    // the client refetches the list after every write (RoutineDto).
    RoutineDto single(AccountAccess access, Person person, Routine routine) {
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

    /**
     * Whether this login may share the routine by link (Duet loop 2): only a routine in its OWN list
     * (the login's own person), that it may change, and that no trainer assigned. "Shared by" is built
     * from the routine's person, so sharing a child's routine would publish the child's name to anyone
     * with the link; a trainer's assigned program is the trainer's to share (Nate, Dec 20).
     */
    // Only routines you made yourself (Nate, Dec 20): on your own list, made by this login, not assigned
    // to you, and not a copy that came from someone's link or Explore. Copy to keeps the original's
    // maker and provenance (copy, above), so a copy of someone else's routine fails here too.
    boolean mayShare(AccountAccess access, Routine routine) {
        return access.isSelf(routine.getPerson().getId())
                && routine.getCreatedByUserId() != null && routine.getCreatedByUserId().equals(access.userId())
                && routine.getAssignedByUserId() == null
                && routine.getSourceRoutineId() == null
                && mayChange(access, routine);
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
    Routine requireVisibleRoutine(AccountAccess access, Person person, Long routineId) {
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
    /**
     * The server's gate for turning Timed on (phase 3): before release, only households switched on
     * from the admin portal. 409 like Family's, for the same reason. Unlike Family it is offered where
     * people can't see each other too: a timed routine is one person's unless it is also Family.
     */
    private void requireTimedAllowed(AccountAccess access) {
        Account account = accountRepository.findById(access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that household."));
        if (!account.hasEarlyAccess(EarlyAccessFeature.TIMED_ROUTINES)) {
            throw new ConflictException("Timed routines aren't switched on for this household yet.");
        }
    }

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
}
