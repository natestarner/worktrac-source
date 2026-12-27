package com.worktrac.backend.person;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.billing.PlanFeature;
import com.worktrac.backend.bodyweight.BodyWeightConsentRepository;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.csvimport.ImportBatchCleanup;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.AccountRole;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.quota.QuotaService;
import com.worktrac.backend.routine.FamilyRoutines;
import com.worktrac.backend.routine.RoutineListPositionRepository;
import com.worktrac.backend.routine.RoutineStepChoiceRepository;
import com.worktrac.backend.routine.RoutineStepTargetRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class PersonService {

    // Kept identical for both "not in this account" and "in this account but you cannot see them",
    // so a member can never use the difference to enumerate the household they're in.
    private static final String NOT_FOUND = "We couldn't find that person.";

    // The 403 a MANAGER gets on the owner's own person. Says who CAN, like PermissionInterceptor's
    // messages, and names nobody: the caller can already see the owner's name on screen.
    /**
     * On both refusals below, so a queued edit or delete of someone else's set can be dropped by the
     * client instead of sitting in its outbox for good: nothing is lost, the server keeps the set as
     * it is. A bare 403 can also come from a proxy in between, and must never drop anything. The
     * client's copy is {@code READ_ONLY_PERSON} in {@code lib/queryClient.js}.
     */
    public static final String READ_ONLY_PERSON = "READ_ONLY_PERSON";

    static final String OWNER_ONLY = "Only the account owner can change their own workouts.";

    private final RoutineStepTargetRepository routineStepTargetRepository;
    private final RoutineStepChoiceRepository routineStepChoiceRepository;
    private final RoutineListPositionRepository routineListPositionRepository;
    private final PersonRepository personRepository;
    private final AccountRepository accountRepository;
    private final QuotaService quotaService;
    private final AccountMembershipRepository membershipRepository;
    private final ImportBatchCleanup importBatchCleanup;
    private final FamilyRoutines familyRoutines;
    private final BodyWeightConsentRepository bodyWeightConsentRepository;

    public PersonService(PersonRepository personRepository, AccountRepository accountRepository,
                          QuotaService quotaService, AccountMembershipRepository membershipRepository,
                          RoutineStepTargetRepository routineStepTargetRepository,
                          RoutineStepChoiceRepository routineStepChoiceRepository,
                          RoutineListPositionRepository routineListPositionRepository,
                          ImportBatchCleanup importBatchCleanup, FamilyRoutines familyRoutines,
                          BodyWeightConsentRepository bodyWeightConsentRepository) {
        this.bodyWeightConsentRepository = bodyWeightConsentRepository;
        this.familyRoutines = familyRoutines;
        this.importBatchCleanup = importBatchCleanup;
        this.routineStepTargetRepository = routineStepTargetRepository;
        this.routineStepChoiceRepository = routineStepChoiceRepository;
        this.routineListPositionRepository = routineListPositionRepository;
        this.personRepository = personRepository;
        this.accountRepository = accountRepository;
        this.quotaService = quotaService;
        this.membershipRepository = membershipRepository;
    }

    // ── THE TWO GUARDS ────────────────────────────────────────────────────────────────────────
    //
    // These replace requireOwnedPerson, which asked only "is this person in my account?". That was
    // the whole authorization boundary while an account had exactly one login; with member logins
    // it is half the question, because the other member of my household is in my account too.
    //
    // ⚠️ THE RENAME IS THE POINT. requireOwnedPerson was deleted rather than kept as a delegating
    // shim, so all 36 call sites became compile errors and each had to be classified read-vs-write
    // by hand. A shim would have let any site silently keep the permissive behaviour, and the
    // failure mode of getting one wrong is invisible: the endpoint keeps working, for everyone.
    // For the same reason, neither new name is the old one -- so a rebase or a stale branch that
    // reintroduces `requireOwnedPerson` fails to compile instead of quietly reopening the hole.
    //
    // STATUS CHOICE, and it is deliberate in both directions:
    //   not in this account, or not visible -> 404, so "doesn't exist" and "not yours" stay
    //                                          indistinguishable (the pre-existing property).
    //   visible but not writable            -> 403, because a 404 there is a lie the UI would
    //                                          immediately contradict -- the member is looking at
    //                                          the person's name on screen while being told they
    //                                          don't exist.

    /** Loads a person the caller is allowed to READ. 404 if they are not in the account or not visible. */
    @Transactional(readOnly = true)
    public Person requireVisiblePerson(Long personId, AccountAccess access) {
        Person person = personRepository.findByIdAndAccount_Id(personId, access.accountId())
                .orElseThrow(() -> new NotFoundException(NOT_FOUND));
        return requireVisiblePerson(person, access, NOT_FOUND);
    }

    /** Loads a person the caller is allowed to WRITE. 404 if not visible, 403 if visible but not theirs. */
    @Transactional(readOnly = true)
    public Person requireWritablePerson(Long personId, AccountAccess access) {
        Person person = personRepository.findByIdAndAccount_Id(personId, access.accountId())
                .orElseThrow(() -> new NotFoundException(NOT_FOUND));
        return requireWritablePerson(person, access, NOT_FOUND);
    }

    /**
     * Permission-only check for a person already loaded through an account-scoped finder.
     *
     * <p>This is what the child-id endpoints use -- PATCH /api/sets/{setId} and friends, which
     * never see a personId and prove tenancy by walking the FK chain up to the account instead.
     * Those finders already answered "is this row in my account?"; this answers the half they
     * cannot. The caller passes its OWN not-found message, because from the caller's side the
     * thing that doesn't exist is the set or the session, not the person behind it.
     */
    public Person requireVisiblePerson(Person person, AccountAccess access, String notFoundMessage) {
        if (access.has(Permission.VIEW_OTHER_PEOPLE) || access.isSelf(person.getId())) {
            return person;
        }
        throw new NotFoundException(notFoundMessage);
    }

    /** Write counterpart of the above, for a person already loaded by an account-scoped finder. */
    public Person requireWritablePerson(Person person, AccountAccess access, String notFoundMessage) {
        // Not visible at all -> the caller must not learn this row exists.
        if (!access.has(Permission.VIEW_OTHER_PEOPLE) && !access.isSelf(person.getId())) {
            throw new NotFoundException(notFoundMessage);
        }
        if (access.isSelf(person.getId())) {
            return person;
        }
        if (!access.has(Permission.WRITE_OTHER_PEOPLE)) {
            throw new ForbiddenException("You can only change your own workouts.", READ_ONLY_PERSON);
        }
        if (isOwnersPersonClosedTo(person, access)) {
            throw new ForbiddenException(OWNER_ONLY, READ_ONLY_PERSON);
        }
        return person;
    }

    /**
     * The same answer as {@link #requireWritablePerson(Person, AccountAccess, String)}, as a boolean,
     * for the one caller that must not throw: {@code WorkoutSetService.findDuplicate}, which decides
     * whether to hand back an existing row. Kept here so "who may write this person" has exactly one
     * definition — that caller used to re-derive it as WRITE_OTHER_PEOPLE-or-self, which would have
     * quietly kept serving a MANAGER the owner's rows.
     */
    public boolean mayWrite(Person person, AccountAccess access) {
        if (access.isSelf(person.getId())) {
            return true;
        }
        return access.has(Permission.WRITE_OTHER_PEOPLE) && !isOwnersPersonClosedTo(person, access);
    }

    /**
     * True when {@code person} is the account owner's own person and this login may not write it.
     *
     * <p>⚠️ Only queries when it has to. An OWNER short-circuits on WRITE_ACCOUNT_OWNER and a MEMBER
     * never reaches here (no WRITE_OTHER_PEOPLE), so the extra lookup is paid only by a MANAGER
     * writing someone who is not themselves — every write an owner makes, which is nearly every write
     * in the app, costs nothing new.
     *
     * <p>An owner whose membership has no person has nothing to protect, and the lookup correctly
     * finds no row.
     */
    private boolean isOwnersPersonClosedTo(Person person, AccountAccess access) {
        if (access.has(Permission.WRITE_ACCOUNT_OWNER)) {
            return false;
        }
        return membershipRepository.existsByAccount_IdAndPerson_IdAndAccountRole(
                access.accountId(), person.getId(), AccountRole.OWNER);
    }

    // ── CRUD ──────────────────────────────────────────────────────────────────────────────────

    /**
     * The people this login may see — everyone in the household, or just themselves.
     *
     * <p>This is the single source of "who exists" for the whole client: the person pill bar, the
     * Profile page and cache warming all read it. Filtering HERE rather than at each of those means
     * a member cannot learn who else is in the household from any of them, and a screen that
     * forgets to filter cannot exist.
     *
     * <p>A member with no person attached sees an empty list rather than everyone. That is the
     * fail-closed direction, and `NoActivePersonScreen` handles it as a real state.
     */
    @Transactional(readOnly = true)
    public List<PersonDto> list(AccountAccess access) {
        // Who has a login of their own besides this one (PersonDto#hasOwnLogin): one query for the
        // household, the same rule RoutineGroupService#invite applies person by person.
        Set<Long> withLogins = membershipRepository.findByAccount_Id(access.accountId()).stream()
                .filter(m -> m.getPerson() != null && !m.getUser().getId().equals(access.userId()))
                .map(m -> m.getPerson().getId())
                .collect(Collectors.toSet());
        Set<Long> withBodyWeight = bodyWeightConsentRepository.findPersonIdsByAccount(access.accountId());
        return personRepository.findByAccount_IdOrderByCreatedAtAscIdAsc(access.accountId()).stream()
                .filter(person -> access.has(Permission.VIEW_OTHER_PEOPLE) || access.isSelf(person.getId()))
                .map(person -> PersonDto.from(person, withLogins.contains(person.getId()), suggestsWeights(access, person),
                        withBodyWeight.contains(person.getId()) && mayWrite(person, access)))
                .toList();
    }

    @Transactional
    public PersonDto add(AccountAccess access, String name, String color) {
        Long accountId = access.accountId();
        // The ceiling is plan-derived: a household tier is bounded by what a family is, a Pro
        // account by the band it bought. Both come off the already-resolved AccountAccess, so this
        // costs no extra query on a write that is rare anyway.
        quotaService.requirePersonCapacity(accountId, personRepository.countByAccount_Id(accountId),
                access.accountPlan(), access.clientSeats());
        Account account = accountRepository.getReferenceById(accountId);
        Person person = new Person(account, name.trim(), false);
        person.setColor(color != null
                ? PersonColor.fromKey(color)
                : PersonColor.nextFor(personRepository.findByAccount_IdOrderByCreatedAtAscIdAsc(accountId)));
        personRepository.save(person);
        return dto(access, person);
    }

    // Writable, not MANAGE_PEOPLE: renaming yourself is something a member may do. Renaming
    // SOMEONE ELSE needs WRITE_OTHER_PEOPLE, which only an owner holds -- so one guard covers both
    // cases without the controller needing to know which one it is.
    @Transactional
    public PersonDto rename(AccountAccess access, Long personId, String name) {
        Person person = requireWritablePerson(personId, access);
        person.setName(name.trim());
        return dto(access, person);
    }

    // Rename's guard: the color is part of how the person shows up, like their name.
    @Transactional
    public PersonDto setColor(AccountAccess access, Long personId, String color) {
        Person person = requireWritablePerson(personId, access);
        person.setColor(PersonColor.fromKey(color));
        return dto(access, person);
    }

    // Same reasoning as rename: the rest timer is a per-person training preference, and a member
    // turning their own off mid-workout must not need the owner.
    @Transactional
    public PersonDto setRestTimerEnabled(AccountAccess access, Long personId, boolean enabled) {
        Person person = requireWritablePerson(personId, access);
        person.setRestTimerEnabled(enabled);
        return dto(access, person);
    }

    // Both increments are written together because the Settings screen configures them together,
    // and a single write keeps the two from being half-applied by a connection that drops between
    // them. Bounds are enforced by StepperIncrementsRequest's bean validation, not here.
    @Transactional
    public PersonDto setStepperIncrements(AccountAccess access, Long personId, BigDecimal weightIncrement,
                                          int durationIncrementSeconds) {
        Person person = requireWritablePerson(personId, access);
        person.setWeightIncrement(weightIncrement);
        person.setDurationIncrementSeconds(durationIncrementSeconds);
        return dto(access, person);
    }

    // Suggested weights (V192). A training preference like the two above, with one difference: a trainer
    // decides it for their clients, so a client can't turn it on for themselves.
    @Transactional
    public PersonDto setSuggestWeights(AccountAccess access, Long personId, boolean enabled) {
        Person person = requireWritablePerson(personId, access);
        requireNotTheTrainersCall(access);
        person.setSuggestWeights(enabled);
        return dto(access, person);
    }

    /** Refuses a client what their trainer decides for them: suggested weights, and turning on body weight. */
    public void requireNotTheTrainersCall(AccountAccess access) {
        if (hasClients(access) && !access.has(Permission.WRITE_OTHER_PEOPLE)) {
            throw new ForbiddenException("Only your trainer can change this.");
        }
    }

    /** On until someone turns it off, except for a trainer's client: off until the trainer turns it on. */
    private static boolean suggestsWeights(AccountAccess access, Person person) {
        return person.getSuggestWeights() != null
                ? person.getSuggestWeights()
                : person.isPrimary() || !hasClients(access);
    }

    private static boolean hasClients(AccountAccess access) {
        return access.accountPlan() != null && access.accountPlan().has(PlanFeature.ROSTER);
    }

    // Only ever a person this login may write.
    private PersonDto dto(AccountAccess access, Person person) {
        return PersonDto.from(person, false, suggestsWeights(access, person),
                bodyWeightConsentRepository.existsById(person.getId()));
    }

    // Visible rather than writable: removing a person deletes their entire training history, so it
    // is gated by REMOVE_PEOPLE at the controller (owner only) rather than by write access to that
    // person. A member must not be able to delete themselves and take their own history with them.
    @Transactional
    public void remove(AccountAccess access, Long personId) {
        Person person = requireVisiblePerson(personId, access);
        if (person.isPrimary()) {
            throw new ConflictException("Cannot remove the primary person on an account");
        }
        // A Family routine is the household's, never deleted along with one person (FamilyRoutines).
        familyRoutines.keepBeforeRemoving(person);
        // Their own targets on other people's family routines go with them: routine_step_targets has
        // no FK to people (V139), so nothing else would. Their own routines' targets go with the steps.
        routineStepTargetRepository.deleteByPersonId(person.getId());
        // And which exercises they do there instead (V183), for the same reason.
        routineStepChoiceRepository.deleteByPersonId(person.getId());
        // And where they had placed other people's family routines in their list (V140), for the
        // same reason.
        routineListPositionRepository.deleteByPersonId(person.getId());
        // Their imports' records (import_batches), even undone ones, which undo keeps: that table's
        // FK to people does not cascade, and can't (ImportBatchCleanup), so without this a person
        // who had ever imported could not be removed (a 503).
        importBatchCleanup.deleteForPerson(person.getId());
        personRepository.delete(person);
    }
}
