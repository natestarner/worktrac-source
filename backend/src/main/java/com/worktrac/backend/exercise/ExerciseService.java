package com.worktrac.backend.exercise;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.AccountRole;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.membership.SharedResourceMessages;
import com.worktrac.backend.workoutset.WorkoutSetRepository;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.quota.QuotaService;
import com.worktrac.backend.routine.RoutineRepository;
import com.worktrac.backend.routine.RoutineVersions;
import org.hibernate.exception.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

@Service
public class ExerciseService {

    private static final Logger log = LoggerFactory.getLogger(ExerciseService.class);
    private static final String CLIENT_KEY_INDEX = "UX_exercises_client_key";

    private final ExerciseRepository exerciseRepository;
    private final AccountRepository accountRepository;
    private final QuotaService quotaService;
    private final WorkoutSetRepository workoutSetRepository;
    private final AccountMembershipRepository membershipRepository;
    private final ExerciseAttributionResolver attributionResolver;
    private final ExerciseMuscleResolver muscleResolver;
    private final ExerciseMuscleWriter muscleWriter;
    private final ExerciseVideoRepository videoRepository;
    private final ExerciseAliasRepository aliasRepository;
    private final ExerciseImageRepository imageRepository;
    private final ExercisePictures pictures;
    private final ExerciseVisibility visibility;
    private final ExerciseSourceRepository sources;
    private final RoutineVersions routineVersions;
    private final RoutineRepository routineRepository;
    private final TransactionTemplate writeTransaction;
    private final TransactionTemplate readTransaction;

    public ExerciseService(ExerciseRepository exerciseRepository, AccountRepository accountRepository,
                            QuotaService quotaService, WorkoutSetRepository workoutSetRepository,
                            AccountMembershipRepository membershipRepository,
                            ExerciseAttributionResolver attributionResolver,
                            ExerciseMuscleResolver muscleResolver,
                            ExerciseMuscleWriter muscleWriter,
                            ExerciseVideoRepository videoRepository,
                            ExerciseAliasRepository aliasRepository,
                            ExerciseImageRepository imageRepository,
                            ExercisePictures pictures,
                            ExerciseVisibility visibility,
                            ExerciseSourceRepository sources,
                            RoutineVersions routineVersions,
                            RoutineRepository routineRepository,
                            PlatformTransactionManager transactionManager) {
        this.exerciseRepository = exerciseRepository;
        this.accountRepository = accountRepository;
        this.quotaService = quotaService;
        this.workoutSetRepository = workoutSetRepository;
        this.membershipRepository = membershipRepository;
        this.attributionResolver = attributionResolver;
        this.muscleResolver = muscleResolver;
        this.muscleWriter = muscleWriter;
        this.videoRepository = videoRepository;
        this.aliasRepository = aliasRepository;
        this.imageRepository = imageRepository;
        this.pictures = pictures;
        this.visibility = visibility;
        this.sources = sources;
        this.routineVersions = routineVersions;
        this.routineRepository = routineRepository;
        this.writeTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction.setReadOnly(true);
    }

    // One row's DTO, for the single-exercise responses (create, rename).
    ExerciseDto toDto(AccountAccess access, Exercise exercise) {
        return ExerciseDto.from(access, exercise, attributionResolver.resolveOne(access, exercise),
                muscleResolver.forExercise(exercise), videoRepository.forExercise(exercise.getId()),
                aliasRepository.forExercise(exercise.getId()), imageRepository.forExercise(exercise.getId()));
    }

    // The full catalog visible to this account, used for search. Grouping/favoriting is now
    // per-person (see PersonExerciseService); this is just the searchable pool.
    //
    // Takes an AccountAccess rather than a bare accountId because the rows it returns now carry a
    // per-login answer (who added this, may I rename it). Same reason CsvImportService.write takes
    // one -- see .claude/rules/backend-core.md.
    @Transactional(readOnly = true)
    public List<ExerciseDto> list(AccountAccess access) {
        List<Exercise> exercises = catalogueFor(access);
        // ⚠️ Resolved ONCE, outside the mapping below. Per-row it is an N+1 across the whole
        // catalog -- see ExerciseAttributionResolver.
        Map<Long, ExerciseAttribution> attribution = attributionResolver.resolve(access, exercises);
        // Same: one query for the whole catalogue (ExerciseMuscleResolver), looked up per row.
        Map<Long, ExerciseMuscles> muscles = muscleResolver.forAccount(access.accountId());
        // And videos: one query, the library's and this account's own (ExerciseVideoRepository).
        Map<Long, ExerciseVideo> videos = videoRepository.forAccount(access.accountId());
        // And search aliases: one query, library rows only (ExerciseAliasRepository).
        Map<Long, List<String>> aliases = aliasRepository.byExercise();
        // And pictures: one query, the library's and this account's own (ExerciseImageRepository).
        Map<Long, String> images = imageRepository.forAccount(access.accountId());
        return exercises.stream()
                .map(exercise -> ExerciseDto.from(access, exercise, attribution.get(exercise.getId()),
                        muscles.getOrDefault(exercise.getId(), ExerciseMuscles.NONE),
                        videos.get(exercise.getId()),
                        aliases.getOrDefault(exercise.getId(), List.of()),
                        images.get(exercise.getId())))
                .toList();
    }

    /**
     * The catalogue this login may SEE, which is not always the whole account's.
     *
     * <p>⚠️ ONE PREDICATE, TWO QUERIES, AND THE PREDICATE IS THE WHOLE FEATURE. An account whose
     * members see everyone (every family account, by construction) gets the account-wide catalogue
     * it always got. An account with private members — a Pro practice — hides rows created by
     * OTHER members from a member, because an exercise name is free text somebody typed about
     * themselves and a roster of strangers is not a family.
     *
     * <p>An OWNER or MANAGER always gets the whole catalogue: they can already see every person in
     * the account, so hiding a row from them would be theatre.
     *
     * <p>⚠️ THIS FILTERS THE READ AND NEVER THE WRITE. {@code add} below must stay able to create
     * an exercise for anybody, because it is a durable offline write and a 403 there would discard
     * the create permanently along with every set queued behind its temp id. Filtering the
     * catalogue costs nothing; refusing the create would cost somebody their workout.
     */
    private List<Exercise> catalogueFor(AccountAccess access) {
        if (seesWholeCatalogue(access)) {
            return exerciseRepository.findVisibleToAccount(access.accountId());
        }
        return exerciseRepository.findVisibleToMember(access.accountId(), access.userId());
    }

    /** The dedup lookup, scoped exactly as {@link #catalogueFor} is. The two must not diverge. */
    private List<Exercise> dedupCandidates(AccountAccess access, String name, String trackingType) {
        if (seesWholeCatalogue(access)) {
            return exerciseRepository.findVisibleByNameAndTrackingType(
                    access.accountId(), name, trackingType);
        }
        return exerciseRepository.findVisibleToMemberByNameAndTrackingType(
                access.accountId(), access.userId(), name, trackingType);
    }

    /** The exercise a create with this name and measure would answer with, or null when it would make one. */
    Exercise sameNamed(AccountAccess access, String name, String trackingType) {
        return dedupCandidates(access, name, trackingType).stream().findFirst().orElse(null);
    }

    /**
     * One of the household's own was changed by hand, in something that travels with a shared routine. A copy of a
     * shared exercise is theirs from now on (V229), and whoever has a copy of a routine with it in is offered the
     * change ({@link RoutineVersions}).
     */
    private void changedByThem(Exercise exercise) {
        sources.nowTheirs(exercise.getId());
        routineVersions.exerciseChanged(exercise.getId());
    }

    // The one predicate lives in ExerciseVisibility, beside the id routes' rule it must agree with.
    private static boolean seesWholeCatalogue(AccountAccess access) {
        return ExerciseVisibility.seesWholeCatalogue(access);
    }

    // ⚠️ NO PERMISSION CHECK LIVES IN HERE, and that is structural rather than an oversight.
    // MEMBER holds CREATE_SHARED_RESOURCE unconditionally, so the handler's annotation is the whole
    // gate and every login that reaches this method is allowed to be here. That matters because
    // this is a DURABLE write: shouldRetryWrite treats a definitive 4xx as terminal, so any 403
    // raised here would discard the create for good, along with every set already queued behind
    // its temp exercise id. See the quota comment further down, which is the same argument.
    //
    // Two copies of ONE create at the same moment (a request the client gave up on at its 15s abort
    // while the server was still working, then retried) both pass the client-key check below, and
    // the second insert hits UX_exercises_client_key. That used to answer 503, "having trouble
    // reaching your data", for an exercise that WAS saved (27 times in 30 days on lower, Duet's
    // Dec 18 run). The loser now looks up the winner and answers with it, exactly as a later replay
    // would -- WorkoutSetService.answeringConcurrentCopies' shape, and for its reason a
    // TransactionTemplate rather than @Transactional: the failed insert has marked its transaction
    // rollback-only, so the winner is read in a new one. A lookup, never a retry; no visible winner
    // (a forged key from another account, a winner that rolled back) rethrows the original error.
    public ExerciseDto add(AccountAccess access, ExerciseRequest request) {
        try {
            return writeTransaction.execute(status -> addInTransaction(access, request));
        } catch (DataIntegrityViolationException e) {
            String clientKey = request.idempotencyKey();
            if (clientKey == null || clientKey.isBlank() || !violates(e, CLIENT_KEY_INDEX)) {
                throw e;
            }
            ExerciseDto winner = readTransaction.execute(status -> exerciseRepository
                    .findByClientKeyAndAccount_Id(clientKey, access.accountId())
                    .map(existing -> toDto(access, existing))
                    .orElse(null));
            if (winner == null) {
                throw e;
            }
            log.info("Answered a concurrent copy of exercise {} with the copy that saved first", winner.id());
            return winner;
        }
    }

    private static boolean violates(DataIntegrityViolationException e, String constraint) {
        return e.getCause() instanceof ConstraintViolationException cve
                && constraint.equalsIgnoreCase(cve.getConstraintName());
    }

    private ExerciseDto addInTransaction(AccountAccess access, ExerciseRequest request) {
        Long accountId = access.accountId();
        // Idempotent create: a retried or offline-replayed create carrying the same client key
        // returns the already-committed exercise instead of inserting a second row. Blank/absent key
        // => no dedup (mirrors WorkoutSetService.findDuplicate). A filtered unique index (V43)
        // backstops the concurrent double-submit the pre-check can't see.
        String clientKey = request.idempotencyKey();
        boolean deduped = clientKey != null && !clientKey.isBlank();
        if (deduped) {
            Optional<Exercise> existing = exerciseRepository.findByClientKeyAndAccount_Id(clientKey, accountId);
            if (existing.isPresent()) {
                // Resolved, never assumed: a replayed create returns a row this caller may not
                // have created, and the stamp was deliberately not transferred above.
                return toDto(access, existing.get());
            }
        }
        // IllegalArgumentException is the app's existing route to an honest 400
        // (GlobalExceptionHandler#handleIllegalArgument) -- no new exception type needed. Validated
        // before the duplicate lookup below, which needs a known-good tracking type to match on.
        String trackingType = request.trackingTypeOrDefault();
        if (!Exercise.isValidTrackingType(trackingType)) {
            throw new IllegalArgumentException("Unknown tracking type: " + trackingType);
        }
        String name = oneSpaced(request.name());

        // Same name AND same measure already visible to this account -> return that exercise rather
        // than inserting a second one. The client (utils/exerciseDuplicates.js) applies the same
        // rule before it ever dispatches; this catches what its cache cannot see -- two devices
        // creating the same exercise while offline, or a create dispatched against a catalog
        // snapshot that predates someone else's.
        //
        // Deliberately NOT a 409, and deliberately no unique index backing it. shouldRetryWrite
        // treats a definitive 4xx as terminal, so a rejected durable create is DISCARDED for good --
        // along with every set already queued behind it against a temp exercise id that would then
        // never resolve. Returning the existing row instead lets that temp id map onto it and those
        // sets land. See .claude/rules/workout-data-model.md.
        //
        // Known gap, accepted: this does not apply the client's "(Time)"/"(Reps)" suffix, so two
        // devices creating the same name offline with DIFFERENT measures still converge to two rows
        // sharing a name. It needs a genuine cross-device offline race, it is no worse than today,
        // and the alternative -- the server silently renaming what the client asked for -- is worse
        // than the gap.
        //
        // ⚠️ SCOPED TO WHAT THIS LOGIN CAN SEE, for the same reason the catalogue is. Resolving a
        // create against a row the caller cannot see would tell them "you already have this" about
        // an exercise that then never appears in their picker — a worse outcome than the duplicate
        // row the dedup was avoiding, and a confusing one to report. Two private clients ending up
        // with their own "Rehab" rows is the correct answer, not a bug.
        List<Exercise> sameNameAndMeasure = dedupCandidates(access, name, trackingType);
        if (!sameNameAndMeasure.isEmpty()) {
            // Same as the idempotency branch: this row is whoever's it already was.
            Exercise existing = sameNameAndMeasure.get(0);
            return toDto(access, existing);
        }

        // Deliberately here, AFTER both dedup branches above. A create that resolves to an
        // existing row adds nothing and must never be refused -- and this is a DURABLE write, so
        // a 403 discards it permanently along with every set queued behind its temp id. Only a
        // create that would genuinely add a row consults the ceiling.
        quotaService.requireExerciseCapacity(accountId,
                exerciseRepository.countByAccount_IdAndDeletedFalse(accountId));

        Account account = accountRepository.getReferenceById(accountId);
        // Stamped only on the branch that genuinely inserts. Both dedup branches above return
        // somebody else's existing row untouched -- re-attributing it to whoever happened to
        // replay a create would quietly transfer authorship, and with it who may rename it.
        // The load type only on the branch that genuinely inserts, like the stamp and the muscles: a
        // replay or a duplicate-name match leaves the existing row's choice alone.
        Exercise exercise = new Exercise(account, name, deduped ? clientKey : null, trackingType,
                access.userId(), request.loadType());
        // ⚠️ Real attribution, not a placeholder: CREATE_EXERCISE's onSettled swaps this response
        // over the optimistic row, so a wrong answer here makes a just-created exercise render as
        // somebody else's.
        Exercise saved = exerciseRepository.save(exercise);
        // Muscles only on the branch that genuinely inserts, like the creator stamp: a create that
        // resolved to an existing row (a replay, a duplicate name, a library exercise) leaves that
        // row's muscles alone -- a replay is not a request to change them. The writer drops what it
        // does not recognise rather than refusing (see ExerciseRequest).
        muscleWriter.replace(saved.getId(), request.primaryMuscles(), request.secondaryMuscles());
        // The picture likewise: only on a genuine insert, and an unknown key is ignored.
        pictures.saveIfKnown(saved.getId(), request.imageKey());
        return toDto(access, saved);
    }

    // Replaces the muscles of one of the household's OWN exercises. Library exercises are described
    // by the app and are not editable (403, like rename). Same "who may" as rename -- the person who
    // added it, or the owner -- and deliberately WITHOUT rename's "nobody else is using it" 409: a
    // name labels everyone's history, but muscles only describe the movement, so correcting them
    // relabels nothing anybody logged.
    //
    // A GATED (online-only) write on the client, so refusing here is honest: there is no outbox
    // behind it to discard. Never refused for WHAT was sent -- unknown codes are dropped.
    @Transactional
    public ExerciseDto updateMuscles(AccountAccess access, Long exerciseId, ExerciseMusclesRequest request) {
        // The id routes' one rule (ExerciseVisibility): outside it is a 404, rename included -- a 403
        // would confirm to a private client that another client's exercise exists (Duet loop 3, P1).
        Exercise exercise = visibility.requireUsable(access, access.selfPersonId(), exerciseId);
        if (exercise.isGlobal()) {
            throw new ForbiddenException("The muscles of preloaded exercises can't be changed");
        }
        if (!access.mayEditSharedResource(exercise.getCreatedByUserId())) {
            throw new ForbiddenException("Only the person who added this exercise, or the account owner, can change its muscles");
        }
        ExerciseMuscles before = muscleResolver.forExercise(exercise);
        muscleWriter.replace(exercise.getId(), request.primaryMuscles(), request.secondaryMuscles());
        if (!before.equals(muscleResolver.forExercise(exercise))) {
            changedByThem(exercise);
        }
        return toDto(access, exercise);
    }

    // Sets whether one of the household's OWN exercises expects a weight ('external') or is done at
    // bodyweight with weight added on top ('bodyweight'). Exactly updateMuscles' shape: library
    // exercises are not editable (their types are reviewed and set by migration), and the "who may"
    // is rename's without rename's in-use 409 -- this changes no logged set and no record, only how
    // the Log screen asks for a first set's weight. A gated (online-only) write on the client, so a
    // refusal here is honest. An unknown value is read as 'external', never refused.
    @Transactional
    public ExerciseDto updateLoadType(AccountAccess access, Long exerciseId, ExerciseLoadTypeRequest request) {
        // The id routes' one rule (ExerciseVisibility): outside it is a 404, rename included -- a 403
        // would confirm to a private client that another client's exercise exists (Duet loop 3, P1).
        Exercise exercise = visibility.requireUsable(access, access.selfPersonId(), exerciseId);
        if (exercise.isGlobal()) {
            throw new ForbiddenException("The type of a preloaded exercise can't be changed");
        }
        if (!access.mayEditSharedResource(exercise.getCreatedByUserId())) {
            throw new ForbiddenException("Only the person who added this exercise, or the account owner, can change its type");
        }
        String before = exercise.getLoadType();
        exercise.setLoadType(request.loadType());
        if (!before.equals(exercise.getLoadType())) {
            changedByThem(exercise);
        }
        return toDto(access, exerciseRepository.save(exercise));
    }

    // Sets, or with null takes off, the picture of one of the household's OWN exercises. updateMuscles'
    // shape and "who may": a library exercise's drawing is the app's, and a picture relabels nothing
    // anybody logged, so there is no in-use 409. A gated (online-only) write on the client, so an
    // unknown key can be refused honestly here, unlike on a create.
    @Transactional
    public ExerciseDto updatePicture(AccountAccess access, Long exerciseId, ExercisePictureRequest request) {
        Exercise exercise = visibility.requireUsable(access, access.selfPersonId(), exerciseId);
        if (exercise.isGlobal()) {
            throw new ForbiddenException("The picture of a preloaded exercise can't be changed");
        }
        if (!access.mayEditSharedResource(exercise.getCreatedByUserId())) {
            throw new ForbiddenException("Only the person who added this exercise, or the account owner, can change its picture");
        }
        String before = imageRepository.forExercise(exercise.getId());
        pictures.replace(exercise.getId(), request.imageKey());
        if (!Objects.equals(before, request.imageKey())) {
            changedByThem(exercise);
        }
        return toDto(access, exercise);
    }

    // Editing is only for an account's own exercises. Preloaded (global) exercises are shared
    // and immutable in the favorites model -- to customise one you favorite it and add your own
    // setup fields via the per-person overlay, or add your own exercise. We therefore no
    // longer fork-on-edit; a global edit attempt is rejected outright.
    @Transactional
    public ExerciseDto update(AccountAccess access, Long exerciseId, ExerciseRequest request) {
        // The id routes' one rule (ExerciseVisibility): outside it is a 404, rename included -- a 403
        // would confirm to a private client that another client's exercise exists (Duet loop 3, P1).
        Exercise exercise = visibility.requireUsable(access, access.selfPersonId(), exerciseId);
        if (exercise.isGlobal()) {
            throw new ForbiddenException("Preloaded exercises can't be edited. Favorite it, or add your own.");
        }

        // ⚠️ THIS IS THE ONLY THING STOPPING A MEMBER RENAMING THE WHOLE HOUSEHOLD'S CATALOG.
        //
        // The handler's annotation was EDIT_ANY_SHARED_RESOURCE (owner-only) and is now
        // EDIT_OWN_SHARED_RESOURCE, which every member holds -- so the interceptor lets every
        // member through to here on purpose, and this line is what refuses. HandlerPermissionCoverageTest
        // asserts that an annotation is PRESENT, never which one, so it cannot catch this being
        // dropped; MemberPermissionsTest is what pins it.
        //
        // 403, not 404, per the guard asymmetry: the exercise is genuinely visible to them -- it is
        // in the shared catalog they search every day -- so pretending it does not exist is a lie
        // the picker contradicts on the same screen.
        if (!access.mayEditSharedResource(exercise.getCreatedByUserId())) {
            throw new ForbiddenException("Only the person who added this exercise, or the account owner, can rename it");
        }

        // ⚠️ RENAME ONLY WHILE NOBODY ELSE IS USING IT.
        //
        // An exercise is household-wide, so its NAME is the label on everyone's history. Having
        // created it does not make it yours forever: once somebody else has logged against it,
        // renaming silently relabels their sets, their Trends and their PRs.
        //
        // "Unused" means nobody OTHER than you has logged against it -- deliberately not "no sets
        // at all". The harm is relabelling somebody ELSE's history, and a rule that stopped you
        // fixing your own typo the moment you used your own exercise would be strictly annoying
        // without preventing anything.
        //
        // The OWNER is exempt: they hold EDIT_ANY_SHARED_RESOURCE, they are the account holder,
        // and -- practically -- they are the remedy this refusal points at. Block them too and the
        // message below has nobody to send you to.
        //
        // 409, NOT 403: the caller is genuinely allowed to rename this exercise and was a moment
        // ago. The permission is real; the household's state is what forbids it. A 403 would say
        // "not yours", which is the wrong diagnosis and points at the wrong fix.
        //
        // Safe to refuse at all because rename is a GATED (online-only) write, not a durable one --
        // see resilience.md's AddEditExerciseModal row. A definitive 4xx surfaces as a toast, never
        // as a discarded queued write.
        if (!access.has(Permission.EDIT_ANY_SHARED_RESOURCE)
                && workoutSetRepository.isUsedByAnotherPerson(exerciseId, access.requireSelfPersonId())) {
            throw new ConflictException(SharedResourceMessages.inUse("exercise",
                    membershipRepository.findOwnerPersonNames(access.accountId(), AccountRole.OWNER)));
        }

        // A name another exercise of the same measure already has, ignoring case (SQL Server's
        // collation is case-insensitive, as is the client's check): create resolves that case to
        // the existing row, so rename must refuse it, or two "Bench Press" rows split one lift's
        // history between them (Duet, Dec 18). Its own name in another case ("bench press" to
        // "Bench Press") is a fix, not a duplicate -- even when the library has since gained the same
        // name, which must not stop a household saving the exercise it already had. Scoped to what
        // this login can see, like create's lookup. A 409 is safe here for the same reason as the
        // one above: rename is gated.
        String newName = oneSpaced(request.name());
        Exercise taken = newName.equalsIgnoreCase(exercise.getName()) ? null
                : dedupCandidates(access, newName, exercise.getTrackingType()).stream()
                        .filter(other -> !other.getId().equals(exercise.getId()))
                        .findFirst().orElse(null);
        if (taken != null) {
            // The existing row's own spelling, which is the one the person will find in the picker.
            throw new ConflictException("There's already an exercise called \"" + taken.getName() + "\".");
        }

        exercise.setName(newName);
        return toDto(access, exercise);
    }

    // Deleting is only for an account's own exercises. Removing a preloaded exercise from your
    // picker is done by unfavoriting it, not by deleting the shared row.
    //
    // Deliberately still takes a bare accountId, and deliberately consults no creator stamp:
    // DELETE_SHARED_RESOURCE is owner-only, so the handler's annotation is the entire decision and
    // there is nothing here for an AccountAccess to answer. A shared row that other people's
    // history already points at is not its creator's alone to remove -- see
    // AccountAccess.mayEditSharedResource for why edit and delete part company here.
    @Transactional
    public void remove(Long accountId, Long exerciseId) {
        Exercise exercise = requireVisibleExercise(accountId, exerciseId);
        if (exercise.isGlobal()) {
            throw new ForbiddenException("Preloaded exercises can't be deleted. Unfavorite it to remove it from your picker.");
        }
        requireInNoRoutine(accountId, exercise);
        exercise.setDeleted(true);
    }

    // Its step would stay behind with no boxes, no Swap and no word why (2.7's end user test, GAP-F4). Refused, like a
    // routine that is in a program, in place of support for a missing exercise (Nate's rule for rare cases).
    private void requireInNoRoutine(Long accountId, Exercise exercise) {
        List<String> in = routineRepository.findNamesUsing(accountId, exercise.getId()).stream()
                .sorted(String.CASE_INSENSITIVE_ORDER).toList();
        if (in.isEmpty()) {
            return;
        }
        List<String> named = new ArrayList<>(in.size() > 4 ? in.subList(0, 3) : in);
        if (in.size() > 4) {
            named.add((in.size() - 3) + " more");
        }
        String last = named.removeLast();
        throw new ConflictException(exercise.getName() + " is in "
                + (named.isEmpty() ? last : String.join(", ", named) + " and " + last) + ". Take it out there first.");
    }

    private Exercise requireVisibleExercise(Long accountId, Long exerciseId) {
        Exercise exercise = exerciseRepository.findById(exerciseId)
                .orElseThrow(() -> new NotFoundException("We couldn't find that exercise."));
        boolean visible = exercise.isGlobal() || exercise.getAccount().getId().equals(accountId);
        if (!visible) {
            throw new NotFoundException("We couldn't find that exercise.");
        }
        return exercise;
    }

    // "My  hip machine" and "My hip machine" look the same on every screen, so they are the same name.
    private static String oneSpaced(String name) {
        return name.trim().replaceAll("\\s+", " ");
    }
}
