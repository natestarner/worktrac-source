package com.worktrac.backend.routine;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.account.EarlyAccessFeature;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseVisibility;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MemberPersonName;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import com.worktrac.backend.reminder.ClientReminderService;
import com.worktrac.backend.routine.RoutineRepository.ProgramUsing;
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
    private final ExerciseVisibility exerciseVisibility;
    private final PersonService personService;
    private final QuotaService quotaService;
    private final AccountMembershipRepository membershipRepository;
    private final RoutineRunService routineRunService;
    private final RoutineTargets targets;
    private final RoutineTags tags;
    private final RoutineChoices choices;
    private final AccountRepository accountRepository;
    private final RoutineListOrder listOrder;
    private final RoutineLinks links;
    private final ClientReminderService clientReminders;
    private final FamilyRoutines familyRoutines;
    private final Covers covers;
    private final RoutinesInUse inUse;
    private final Clock clock;

    public RoutineService(RoutineRepository routineRepository, ExerciseVisibility exerciseVisibility,
                           PersonService personService,
                           QuotaService quotaService, AccountMembershipRepository membershipRepository,
                           RoutineRunService routineRunService, RoutineTargets targets,
                           AccountRepository accountRepository, RoutineListOrder listOrder, RoutineLinks links,
                           ClientReminderService clientReminders, FamilyRoutines familyRoutines, RoutineChoices choices,
                           RoutineTags tags, Covers covers, RoutinesInUse inUse, Clock clock) {
        this.inUse = inUse;
        this.choices = choices;
        this.familyRoutines = familyRoutines;
        this.clientReminders = clientReminders;
        this.links = links;
        this.listOrder = listOrder;
        this.targets = targets;
        this.tags = tags;
        this.accountRepository = accountRepository;
        this.routineRepository = routineRepository;
        this.exerciseVisibility = exerciseVisibility;
        this.personService = personService;
        this.quotaService = quotaService;
        this.membershipRepository = membershipRepository;
        this.routineRunService = routineRunService;
        this.covers = covers;
        this.clock = clock;
    }

    /**
     * The person's Routines list, in the person's own order, family routines mixed in wherever they
     * put them (phase 2a, Nate, Dec 6: one list, no Family group). Every step carries THIS person's
     * targets.
     *
     * @param withPrograms also the routines that live inside the person's programs (V217), after the list.
     *                     They are on no list, so an app from before programs doesn't ask and never shows one
     */
    @Transactional(readOnly = true)
    public List<RoutineDto> list(AccountAccess access, Long personId, boolean withPrograms) {
        Person person = personService.requireVisiblePerson(personId, access);
        List<Routine> routines = new ArrayList<>(listOrder.listFor(access, person));
        if (withPrograms) {
            routines.addAll(listOrder.withCollections(routineRepository.findInProgramsOf(person.getId(),
                    access.accountId(), access.membersSeeEveryone())));
        }
        return view(access, person, routines);
    }

    @Transactional(readOnly = true)
    public List<RoutineDto> list(AccountAccess access, Long personId) {
        return list(access, personId, false);
    }

    /** These routines as this person sees them, with everything the list shows about each. */
    private List<RoutineDto> view(AccountAccess access, Person person, List<Routine> routines) {
        // How often each has been done (phase 1d): one statement for the whole list, like the names.
        Map<Long, RoutineRunService.Tally> tallies = routines.isEmpty()
                ? Map.of()
                : routineRunService.tallies(person.getId(), access.accountId());

        // Each copy's source while it is shared, one statement for the whole list and only when there are
        // copies. Its link code is what the page and Explore match on (S5); its version says whether the
        // creator has changed it since. The other household's routine id never leaves.
        List<Long> sourceIds = routines.stream().map(Routine::getSourceRoutineId)
                .filter(java.util.Objects::nonNull).distinct().toList();
        Map<Long, Routine> sources = sourceIds.isEmpty() ? Map.of()
                : routineRepository.findSharedByIdIn(sourceIds).stream()
                        .collect(Collectors.toMap(Routine::getId, source -> source));

        View view = viewFor(access, person, routines);
        Map<Long, String> nameByUserId = view.nameByUserId();
        return routines.stream()
                .map(routine -> toDto(routine, view,
                        routine.getAssignedByUserId() == null ? null : nameByUserId.get(routine.getAssignedByUserId()),
                        routine.isProgramsCopy() ? RoutineRunService.ofCopy(tallies, routine) : tallies.get(routine.getId()),
                        routine.getCreatedByUserId() == null ? null : nameByUserId.get(routine.getCreatedByUserId()),
                        routine.getSourceRoutineId() == null ? null : sources.get(routine.getSourceRoutineId())))
                .toList();
    }

    @Transactional
    public RoutineDto create(AccountAccess access, Long personId, RoutineRequest sent) {
        RoutineRequest request = sent.inPlayOrder();
        Person person = personService.requireWritablePerson(personId, access);
        // Counted against whoever it will belong to.
        Person owner = Boolean.TRUE.equals(request.family()) ? familyRoutines.primaryPersonOf(person) : person;
        quotaService.requireRoutineCapacity(access.accountId(), owner.getId(),
                routineRepository.countByPerson_IdAndProgramIdIsNull(owner.getId()));
        Routine routine = new Routine(person, request.name().trim(), access.userId());
        routine.setSortOrder(listOrder.topOf(person));
        boolean family = Boolean.TRUE.equals(request.family());
        if (family) {
            requireFamilyAllowed(access);
        }
        if (Routine.TIMED.equals(request.routineType())) {
            requireTimedAllowed(access);
            routine.setRoutineType(Routine.TIMED);
        }
        List<Exercise> exercises = resolveVisibleExercises(access, person.getId(), request.exerciseIds());
        attachExercises(routine, exercises);
        Map<Long, Exercise> others = otherExercises(access, person.getId(), request);
        writeAlternatives(routine, request, others);
        writeStepSettings(routine, request);
        writeRoundsAndSections(access, routine, request);
        // Saved first: a target names its step by id, which IDENTITY assigns on insert.
        routineRepository.saveAndFlush(routine);
        writeChoices(person, routine, request, others);
        targets.writeFromRows(person, routine, request.exercises());
        targets.writePlan(person, routine, Map.of(), step -> true);
        if (family) {
            familyRoutines.share(routine);
        }
        tags.write(access, routine, request);
        return single(access, person, routine);
    }

    /**
     * Saves a routine from this person's list: the routine itself (name, steps, Family) when this login
     * may change it, and this person's own targets. A family routine the login may not change answers
     * 403 (the client offers only Your targets for it: {@link #saveTargets}).
     */
    @Transactional
    public RoutineDto update(AccountAccess access, Long personId, Long routineId, RoutineRequest sent) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        requireMayChange(access, routine, true);
        inUse.requireNobodyDoing(access, List.of(routineId), "change it");
        RoutineRequest request = RoutineCircuits.complete(routine, sent);
        String contentBefore = contentOf(routine);
        String planBefore = planOf(routine);
        Map<Long, PlanTarget> theirsBefore = targets.setsAndReps(person, routine);
        boolean newlyShared = false;
        if (request.family() != null && request.family() != routine.isFamily()) {
            if (request.family()) {
                requireFamilyAllowed(access);
                // Newly shared: on top of everyone else's list, like a routine they just made.
                familyRoutines.share(routine);
                newlyShared = true;
            } else {
                requireNobodyElseNeeds(access, person, routine);
                familyRoutines.unshare(routine, person);
            }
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
        List<Exercise> exercises = resolveVisibleExercises(access, routine.getPerson().getId(), request.exerciseIds());
        boolean hadRoundsOrSections = usesRoundsOrSections(routine);
        Set<Long> stepsBefore = routine.getExercises().stream().map(RoutineExercise::getId).collect(Collectors.toSet());
        Map<Long, String> kindsBefore = routine.getExercises().stream()
                .collect(Collectors.toMap(RoutineExercise::getId, step -> step.getExercise().getTrackingType()));
        Map<Long, Exercise> others = otherExercises(access, routine.getPerson().getId(), request);
        keepSteps(routine, request.exercises(), exercises);
        writeAlternatives(routine, request, others);
        writeStepSettings(routine, request);
        writeRoundsAndSections(access, routine, request, hadRoundsOrSections);
        // A new version only when what a copy would show changed (V153): not the Family switch,
        // not anyone's own targets. A save that changed nothing is not an update for anyone who added it.
        boolean contentChanged = !contentBefore.equals(contentOf(routine));
        if (contentChanged) {
            routine.markContentChanged();
            // The programs it is in have changed with it, for whoever added one of them.
            routineRepository.markProgramsChanged(routine.getId(), true);
        }
        routineRepository.saveAndFlush(routine);
        writeChoices(person, routine, request, others);
        targets.writeFromRows(person, routine, request.exercises());
        targets.carryToReplacements(person, routine, request.exercises(), kindsBefore);
        boolean plans = newlyShared || isMaker(person, routine);
        // A copy nobody else sees keeps its creator's: this person's own go over them, and once cleared show them again.
        boolean plansCopied = plans && (routine.isFamily() || routine.getShareCode() != null
                || routine.getSourceRoutineId() != null && routineRepository.isInSharedProgram(routine.getId()));
        // A step just added is nobody's yet, so whoever added it has planned it.
        targets.writePlan(person, routine, theirsBefore, step -> !stepsBefore.contains(step.getId())
                || (step.getSourceStepId() == null ? plans : plansCopied));
        if (!contentChanged && !planBefore.equals(planOf(routine)) && showsPlan(routine)) {
            routine.markPlanChanged();
            routineRepository.markProgramsChanged(routine.getId(), false);
        }
        tags.write(access, routine, request);
        return single(access, person, routine);
    }

    // A link from before V226 shows no sets or reps, so whoever added it is told of no change in them.
    private boolean showsPlan(Routine routine) {
        return routine.getShareCode() == null || routine.isShareHasTargets()
                || routineRepository.isInSharedProgram(routine.getId());
    }

    /** The sets and reps a copy carries, as one comparable string: {@link #contentOf}'s other half. */
    static String planOf(Routine routine) {
        return routine.getExercises().stream()
                .map(step -> step.getId() + ":" + PlanTarget.text(step.getPlan(), false)).collect(Collectors.joining("|"));
    }

    /**
     * Before a routine gets a link that shows its plan. On somebody's own list the plan becomes what they aim for now,
     * which is what the screen they share it from shows. A Family routine's is changed only by a save, so all that is
     * filled in is what one last saved before V226 lacks: how many sets, and each set's reps. Whoever has a copy from
     * a link that showed none is offered them.
     */
    void readyPlan(Routine routine) {
        String before = planOf(routine);
        Person maker = familyRoutines.makerOf(routine);
        Map<Long, PlanTarget> theirs = targets.setsAndReps(maker, routine);
        targets.writePlan(maker, routine, theirs, step -> !routine.isFamily() || isOnlyFirstSet(step, theirs.get(step.getId())));
        boolean newToCopies = !routine.isShareHasTargets()
                && routine.getExercises().stream().anyMatch(step -> step.getPlan() != null);
        if ((newToCopies || !before.equals(planOf(routine))) && routineRepository.existsBySourceRoutineIdAndSourceVersionIsNotNull(routine.getId())) {
            routine.markPlanChanged();
        }
    }

    private static boolean isOnlyFirstSet(RoutineExercise step, PlanTarget theirs) {
        PlanTarget plan = step.getPlan();
        return theirs != null && (plan == null || plan.setCount() == null && plan.sets().size() == 1
                && !theirs.sets().isEmpty() && theirs.sets().getFirst().equals(plan.sets().getFirst()));
    }

    /**
     * What a copy of this routine carries, as one comparable string: name, type, rounds and the rest
     * between them, its circuits, and each step's circuit, exercise, section, settings and alternatives, in
     * order. Never the plan's sets and reps ({@link #planOf}), anyone's own targets or which alternative somebody does, and never the Family switch
     * (a copy is never Family) or tags (a label, nothing anyone trains by: not an update to offer).
     */
    static String contentOf(Routine routine) {
        StringBuilder out = new StringBuilder()
                .append(routine.getName()).append('|').append(routine.getRoutineType()).append('|')
                .append(routine.getRounds()).append('|').append(routine.getRoundRestSeconds()).append('|')
                .append(routine.isRoundRestUntilReady());
        RoutineCircuits.Placed placed = RoutineCircuits.of(routine);
        placed.toDtos().forEach(circuit -> out.append('|').append(circuit));
        for (RoutineExercise step : routine.getExercises()) {
            StepSettings settings = step.getSettings();
            out.append("|").append(placed.indexOf(step)).append(':').append(step.getId()).append(':').append(step.getExercise().getId())
                    .append(':').append(step.getSection()).append(':').append(settings.stepMode())
                    .append(':').append(settings.durationSeconds()).append(':').append(settings.restAfterSeconds())
                    .append(':').append(settings.note());
            for (RoutineStepAlternative other : step.getAlternatives()) {
                out.append('/').append(other.getExercise().getId()).append(':').append(other.getNote());
            }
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
        Map<Long, RoutineExercise> steps = routine.getExercises().stream()
                .collect(Collectors.toMap(RoutineExercise::getId, step -> step));
        Map<RoutineExercise, Exercise> chosen = new HashMap<>();
        for (RoutineTargetsRequest.StepTarget target : request.targets()) {
            RoutineExercise step = steps.get(target.stepId());
            if (step != null && target.chosenExerciseId() != null) {
                chosen.put(step, exerciseVisibility.requireUsable(access, person.getId(), target.chosenExerciseId()));
            }
        }
        choices.write(person, routine, chosen);
        targets.writeFromRequest(person, routine, request);
        return single(access, person, routine);
    }

    /**
     * The exercise this person does at a step from now on ("Which one will you do?" on the routine's page,
     * and "Keep for next time"). Theirs alone, so anyone who can log for them may set it, on a routine they
     * can't change too, and it never counts as changing the routine.
     *
     * <p>Queued offline, so it refuses only what can never be right: a step taken out of the routine since
     * is nothing to choose for, not an error.
     */
    @Transactional
    public void choose(AccountAccess access, Long personId, Long routineId, Long stepId, Long exerciseId) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        RoutineExercise step = routine.getExercises().stream().filter(s -> s.getId().equals(stepId)).findFirst().orElse(null);
        if (step == null) {
            return;
        }
        choices.write(person, routine, Map.of(step, exerciseVisibility.requireUsable(access, person.getId(), exerciseId)));
    }

    /**
     * A suggested weight taken on the Log screen (or its Undo): this person's target at one step moves up.
     * Theirs alone, so anyone who can log for them may do it, on a routine they can't change too.
     *
     * <p>Queued offline like {@link #choose}, so what has gone or changed since is nothing to do, not an error.
     */
    @Transactional
    public void raiseTarget(AccountAccess access, Long personId, Long routineId, Long stepId, RaiseTargetRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        RoutineExercise step = routine.getExercises().stream().filter(s -> s.getId().equals(stepId)).findFirst().orElse(null);
        if (step == null) {
            return;
        }
        targets.raise(person, routine, step, request);
    }

    private boolean isMaker(Person person, Routine routine) {
        return familyRoutines.makerOf(routine).getId().equals(person.getId());
    }

    @Transactional
    public void delete(AccountAccess access, Long personId, Long routineId) {
        Person person = personService.requireWritablePerson(personId, access);
        Routine routine = requireVisibleRoutine(access, person, routineId);
        requireMayChange(access, routine, false);
        requireInNoProgram(access, person, routine);
        inUse.requireNobodyDoing(access, List.of(routineId), "delete it");
        routineRepository.delete(routine);
    }

    // The program would lose its workouts, whoever is doing it and whether or not they have finished it. It names every
    // one, so that taking the routine out of them is one trip.
    private void requireInNoProgram(AccountAccess access, Person person, Routine routine) {
        List<ProgramUsing> programs = routineRepository.findProgramsUsing(routine.getId());
        if (programs.isEmpty()) {
            return;
        }
        List<String> named = programs.stream().map(p -> isOnListOf(person, access, p)
                ? "the program \"" + p.getName() + "\"" : somebodyElses(access, p)).toList();
        int last = named.size() - 1;
        String all = last == 0 ? named.get(0) : String.join(", ", named.subList(0, last)) + " and " + named.get(last);
        throw new ConflictException("This routine is in " + all + ". Take it out of "
                + (last == 0 ? "that program" : "those programs") + " first.");
    }

    // Turning Family off gives the routine to this person alone, so a program that anybody else does keeps it Family.
    private void requireNobodyElseNeeds(AccountAccess access, Person person, Routine routine) {
        for (ProgramUsing program : routineRepository.findProgramsUsing(routine.getId())) {
            if (program.getFamily()) {
                throw new ConflictException("Everyone doing \"" + program.getName()
                        + "\" needs this routine, so it stays a Family routine.");
            }
            if (!program.getPersonId().equals(person.getId())) {
                String whose = somebodyElses(access, program);
                throw new ConflictException(Character.toUpperCase(whose.charAt(0)) + whose.substring(1)
                        + " needs this routine, so it stays a Family routine.");
            }
        }
    }

    // ProgramRepository's SEEN_BY, for a program already loaded.
    private static boolean isOnListOf(Person person, AccountAccess access, ProgramUsing program) {
        return program.getPersonId().equals(person.getId())
                || (program.getFamily() && (access.membersSeeEveryone() || access.userId().equals(program.getCreatedByUserId())));
    }

    // Named only to a login that may see that person at all: a trainer's clients don't learn about each other.
    private static String somebodyElses(AccountAccess access, ProgramUsing program) {
        return access.has(Permission.VIEW_OTHER_PEOPLE) || access.isSelf(program.getPersonId())
                ? program.getPersonName() + "'s program \"" + program.getName() + "\""
                : "somebody else's program";
    }

    @Transactional
    public List<RoutineDto> copy(AccountAccess access, Long personId, Long routineId, CopyRoutineRequest request) {
        Person sourcePerson = personService.requireVisiblePerson(personId, access);
        Routine source = requireVisibleRoutine(access, sourcePerson, routineId);

        // Exercise visibility is account-scoped, not person-scoped, so resolve it once
        // and reuse the same list for every target person instead of re-validating per target.
        List<Exercise> exercises = resolveVisibleExercises(access, sourcePerson.getId(),
                source.getExercises().stream().map(re -> re.getExercise().getId()).toList());

        // The targets as the source person sees them (their own, or the plan's), position by position: what a copy carries unless its new person has their own.
        View sourceView = viewFor(access, sourcePerson, List.of(source));
        List<RoutineExerciseDto> sourceSteps = steps(source, sourceView);

        List<RoutineDto> copies = new ArrayList<>();
        for (Long targetPersonId : request.targetPersonIds()) {
            Person target = personService.requireWritablePerson(targetPersonId, access);
            // A copy into a list that already shows the original -- its own person's, or anyone's when it
            // is a Family routine -- is a second copy to change, so it is named apart from the original.
            // Into anyone else's the name is kept: it is their first.
            // One that lives inside a program is on no list, so its copy is always their first.
            boolean alreadyListed = source.getProgramId() == null
                    && (target.getId().equals(source.getPerson().getId())
                    || (source.isFamily() && access.membersSeeEveryone()));
            String name = alreadyListed
                    ? copyName(source.getName(), routineRepository.findListedFor(target.getId(), access.accountId(),
                            access.membersSeeEveryone()).stream().map(Routine::getName).toList())
                    : source.getName();
            // Never Family: a copy, of a family routine too, is a normal one-person routine of its own.
            Routine copy = new Routine(target, name, access.userId());
            // A copy keeps what kind of routine it is and every step's settings (the plan: "Copying a
            // timed routine, to yourself or anyone, keeps every step setting"). Not gated: copying
            // turns nothing on that the original didn't already have.
            copy.setRoutineType(source.getRoutineType());
            // The target's head, not the source's position -- a copy (or a trainer's assigned
            // program) is new to the list it arrives in, so it goes on top like any new routine.
            // Re-read per target because each one has its own numbering, and because copying to
            // the same person twice must not reuse a position.
            copy.setSortOrder(listOrder.topOf(target));
            copySteps(source, exercises, copy);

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
                copy.markCopyOf(source.getId());
            }
            routineRepository.saveAndFlush(copy);
            choices.copyOnto(source, target, copy);
            targets.copyOnto(source, sourceSteps, target, copy);
            tags.copyWithin(access, source, copy);
            covers.copyWithin(source.getId(), copy.getId());

            copies.add(single(access, target, copy));
            if (Boolean.TRUE.equals(request.letThemKnow())) {
                clientReminders.routineAssigned(access, target, copy.getName());
            }
        }
        return copies;
    }

    // The steps, everything everyone shares about them, and the circuits they are in.
    private void copySteps(Routine source, List<Exercise> exercises, Routine copy) {
        attachExercises(copy, exercises);
        for (int i = 0; i < copy.getExercises().size() && i < source.getExercises().size(); i++) {
            RoutineExercise from = source.getExercises().get(i);
            RoutineExercise step = copy.getExercises().get(i);
            step.setSettings(from.getSettings());
            step.setSection(from.getSection());
            step.setPlan(from.getPlan());
            step.setAlternatives(from.getAlternatives().stream().map(RoutineStepAlternative::values).toList());
        }
        RoutineCircuits.copyOnto(source, copy, false);
    }

    /**
     * A program's own copy of a routine on somebody's Routines list ({@link ProgramRoutines#takeIn}): the same steps
     * in the same order, with everybody's own targets and choices, because whoever does the program did the routine.
     * It keeps whose assignment it was: a trainer's routine is still the trainer's to share.
     */
    Routine copyIntoProgram(AccountAccess access, Routine source, Person owner, Long programId) {
        Routine copy = new Routine(owner, source.getName(), access.userId());
        copy.setRoutineType(source.getRoutineType());
        copy.livesIn(programId);
        // The one on the Routines list, also when this is a copy of another program's.
        copy.markCopyOf(source.isProgramsCopy() ? source.getSourceRoutineId() : source.getId());
        if (source.getAssignedByUserId() != null) {
            copy.markAssignedBy(source.getAssignedByUserId(), source.getAssignedAt());
        }
        copySteps(source, source.getExercises().stream().map(RoutineExercise::getExercise).toList(), copy);
        routineRepository.saveAndFlush(copy);
        choices.copyForEveryone(source, copy);
        targets.copyForEveryone(source, copy);
        tags.copyWithin(access, source, copy);
        covers.copyWithin(source.getId(), copy.getId());
        return copy;
    }

    /**
     * Changes made to a routine while its program was being built, on the program's copy of it.
     *
     * @param steps the ids the request's rows use for the steps the copy has, and what the copy calls them
     * @return the same for the steps this added, which the request numbers itself, below 0
     */
    Map<Long, Long> editInProgram(AccountAccess access, Person person, Routine copy, RoutineRequest changes, Map<Long, Long> steps) {
        RoutineRequest request = changes.with(changes.exercises().stream().map(row -> row.forSteps(steps)).toList(), changes.circuits());
        // In the order the save puts them, which is the order of the steps after it.
        List<Long> named = RoutineCircuits.complete(copy, request).exercises().stream().map(RoutineExerciseRequest::id).toList();
        update(access, person.getId(), copy.getId(), request.withoutFamily());
        Map<Long, Long> added = new HashMap<>();
        for (int i = 0; i < named.size(); i++) {
            if (named.get(i) != null && named.get(i) < 0) {
                added.put(named.get(i), copy.getExercises().get(i).getId());
            }
        }
        return added;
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

    // The id routes' one rule (ExerciseVisibility, Duet loop 3 P1), for the routine's own person: a
    // private client may save a step only with an exercise from their catalogue or already in their
    // own sets or routines -- so editing a routine a trainer assigned, with another client's exercise
    // in it, still saves. A trainer sees the whole catalogue, so Copy to... works as it always did.
    // ONE query for the whole list (it once looped findById, N selects per request), any id outside
    // the rule an indistinguishable 404, and the caller's ORDER kept: it is the step order.
    private List<Exercise> resolveVisibleExercises(AccountAccess access, Long personId, List<Long> exerciseIds) {
        return exerciseVisibility.requireAllUsable(access, personId, exerciseIds);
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
        RoutineExercise[] kept = RoutineCircuits.match(routine.getExercises(), requested);
        List<RoutineExercise> ordered = new ArrayList<>();
        for (int i = 0; i < requested.size(); i++) {
            RoutineExercise step = kept[i] != null ? kept[i] : new RoutineExercise(routine, exercises.get(i), i);
            step.setSortOrder(i);
            ordered.add(step);
        }

        // Remove only what nobody claimed, and add only what is new: taking a kept step out of the
        // collection and putting it back would let orphanRemoval delete it.
        routine.getExercises().removeIf(step -> !ordered.contains(step));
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

    // The exercises a save names besides its steps' own: alternatives and the person's choices. Under the
    // same rule as the steps, in one query.
    private Map<Long, Exercise> otherExercises(AccountAccess access, Long personId, RoutineRequest request) {
        Set<Long> ids = new java.util.LinkedHashSet<>();
        for (RoutineExerciseRequest row : request.exercises()) {
            if (row.alternatives() != null) {
                row.alternatives().forEach(a -> ids.add(a.exerciseId()));
            }
            if (row.chosenExerciseId() != null) {
                ids.add(row.chosenExerciseId());
            }
        }
        if (ids.isEmpty()) {
            return Map.of();
        }
        return resolveVisibleExercises(access, personId, List.copyOf(ids)).stream()
                .collect(Collectors.toMap(Exercise::getId, exercise -> exercise));
    }

    /** Each step's alternatives, by position like the settings. A row that names none (an older build) keeps them. */
    private void writeAlternatives(Routine routine, RoutineRequest request, Map<Long, Exercise> others) {
        List<RoutineExercise> steps = routine.getExercises();
        for (int i = 0; i < steps.size() && i < request.exercises().size(); i++) {
            List<StepAlternativeRequest> sent = request.exercises().get(i).alternatives();
            if (sent != null) {
                steps.get(i).setAlternatives(sent.stream()
                        .map(a -> new RoutineStepAlternative.Values(others.get(a.exerciseId()), a.note())).toList());
            }
        }
    }

    private void writeChoices(Person person, Routine routine, RoutineRequest request, Map<Long, Exercise> others) {
        Map<RoutineExercise, Exercise> chosen = new HashMap<>();
        for (int i = 0; i < routine.getExercises().size() && i < request.exercises().size(); i++) {
            Long exerciseId = request.exercises().get(i).chosenExerciseId();
            if (exerciseId != null) {
                chosen.put(routine.getExercises().get(i), others.get(exerciseId));
            }
        }
        choices.write(person, routine, chosen);
    }

    /**
     * Rounds, the rest between them and each step's section (V147), from a create or save. Each part a
     * request leaves out (a build from before rounds) keeps what the routine and its kept steps have.
     * Sections are by POSITION, like the settings: {@link RoutineRequest#inPlayOrder} has already put
     * the rows, and so the steps, in that order. The circuits (V206) are written last.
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
        RoutineCircuits.write(routine, request);
        if (!hadRoundsOrSections && usesRoundsOrSections(routine)) {
            requireRoundsAllowed(access);
        }
    }

    private static boolean usesRoundsOrSections(Routine routine) {
        return routine.getRounds() > 1 || !routine.getCircuits().isEmpty()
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
     * their own targets and choices, the household's logins by the name of their person (who assigned or made a
     * routine; empty when nothing needs one), and whether this login may write the person at all.
     */
    private record View(Person person, AccountAccess access, boolean mayWritePerson,
                        RoutineTargets.Own own, Map<Long, Exercise> chosen,
                        Map<Long, String> nameByUserId, Map<Long, CoverDto> covers, boolean addsCovers) {
    }

    private View viewFor(AccountAccess access, Person person, Collection<Routine> routines) {
        RoutineTargets.Own own = routines.isEmpty() ? RoutineTargets.Own.NONE : targets.ownOf(person.getId());
        Map<Long, Exercise> chosen = routines.isEmpty() ? Map.of() : choices.ownByStep(person.getId());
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
        return new View(person, access, personService.mayWrite(person, access), own, chosen, nameByUserId,
                covers.ofRoutines(routines.stream().map(Routine::getId).toList()), covers.mayAdd(access.userId()));
    }

    private List<RoutineExerciseDto> steps(Routine routine, View view) {
        RoutineCircuits.Placed placed = RoutineCircuits.of(routine);
        return routine.getExercises().stream()
                .map(step -> RoutineExerciseDto.from(step, view.own().byStep().get(step.getId()),
                        view.own().othersAt(step.getId()), view.chosen().get(step.getId()), routine.isFamily(),
                        placed.of(step)))
                .toList();
    }

    private RoutineDto toDto(Routine routine, View view, String assignedByName, RoutineRunService.Tally tally,
                             String managedByName) {
        return toDto(routine, view, assignedByName, tally, managedByName, null);
    }

    private RoutineDto toDto(Routine routine, View view, String assignedByName, RoutineRunService.Tally tally,
                             String managedByName, Routine source) {
        boolean editable = view.mayWritePerson() && mayChange(view.access(), routine);
        boolean canShare = mayShare(view.access(), routine,
                routine.getCreatedByUserId() != null && view.nameByUserId().containsKey(routine.getCreatedByUserId()));
        return RoutineDto.from(routine, steps(routine, view), assignedByName, tally,
                editable, managedByName,
                routine.getCreatedByUserId() != null
                        && routine.getCreatedByUserId().equals(view.access().userId()),
                view.access().membersSeeEveryone(),
                canShare,
                source == null || routine.getProgramId() != null ? null : source.getShareCode(),
                // The link's rule is read only for a copy that is behind, so an ordinary list costs nothing more.
                // One inside a program is updated with it (ProgramUpdateService), never on its own.
                editable && source != null && routine.getProgramId() == null && routine.isBehind(source.getVersion()) && links.isLive(source),
                view.covers().get(routine.getId()), canShare && view.addsCovers());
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
     * person it belongs to, which is the account's primary person (FamilyRoutines) and so nobody new.
     * Everyone else, somebody whose list it was made in included, changes only their own targets.
     */
    boolean mayChange(AccountAccess access, Routine routine) {
        return !routine.isFamily()
                || access.mayEditSharedResource(routine.getCreatedByUserId())
                || personService.mayWrite(routine.getPerson(), access);
    }

    /**
     * Whether this login may share the routine by link (Duet loop 2): only a routine that is its own,
     * that it may change, and that no trainer assigned. "Shared by" names that person
     * ({@code RoutineLinks#sharedBy}), so sharing a child's routine would publish the child's name to
     * anyone with the link; a trainer's assigned program is the trainer's to share (Nate, Dec 20).
     *
     * <p>Its own is: on its own person's list for a personal routine, made by this login for a Family one
     * ({@code FamilyRoutines#makerOf}), or left behind by a maker who is gone, for the account's owner.
     */
    // A copy from a link, Explore or Copy to may be shared too, and reads "Shared by" its sharer (Nate,
    // Dec 20, round 2: the simpler rule replaced "only routines you made").
    boolean mayShare(AccountAccess access, Routine routine) {
        return !routine.getPerson().getAccount().isSharingOff()
                && routine.getAssignedByUserId() == null
                && access.isSelf(familyRoutines.makerOf(routine).getId())
                && mayChange(access, routine);
    }

    // The same answer for a list, without a read per routine: `makerIsHere` is whether the login that
    // made it still has a person in this household.
    private boolean mayShare(AccountAccess access, Routine routine, boolean makerIsHere) {
        boolean theirs = routine.isFamily() && makerIsHere
                ? access.selfPersonId() != null && routine.getCreatedByUserId().equals(access.userId())
                : access.isSelf(routine.getPerson().getId());
        return theirs && routine.getAssignedByUserId() == null && mayChange(access, routine)
                && !routine.getPerson().getAccount().isSharingOff();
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

    /** A routine in a program somebody else in the household has started ({@link ProgramRoutines}): Family from now on. */
    void shareForProgram(AccountAccess access, Routine routine) {
        requireFamilyAllowed(access);
        requireMayChange(access, routine, true);
        Person person = routine.getPerson();
        familyRoutines.share(routine);
        targets.writePlan(person, routine, targets.setsAndReps(person, routine), step -> true);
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
