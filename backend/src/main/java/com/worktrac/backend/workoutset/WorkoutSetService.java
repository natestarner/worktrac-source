package com.worktrac.backend.workoutset;

import com.worktrac.backend.account.Account;
import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseVisibility;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.routine.RoutineRunService;
import com.worktrac.backend.stats.BestDto;
import com.worktrac.backend.stats.StatsService;
import com.worktrac.backend.workoutsession.WorkoutSession;
import com.worktrac.backend.workoutsession.WorkoutSessionDto;
import com.worktrac.backend.workoutsession.WorkoutSessionRepository;
import com.worktrac.backend.workoutsession.WorkoutSessionService;
import org.hibernate.exception.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.function.Supplier;

@Service
public class WorkoutSetService {

    private static final Logger log = LoggerFactory.getLogger(WorkoutSetService.class);
    private static final String CLIENT_KEY_INDEX = "UX_workout_sets_client_key";
    // A run's key (V133). Two copies of a run's FIRST set racing both open the run; the loser trips
    // this one before it reaches the set's own, and is answered the same way (answeringConcurrentCopies).
    private static final String RUN_KEY_INDEX = "UX_routine_runs_client_key";

    private final WorkoutSetRepository workoutSetRepository;
    private final WorkoutSessionRepository workoutSessionRepository;
    private final WorkoutSessionService workoutSessionService;
    private final ExerciseVisibility exerciseVisibility;
    private final AccountRepository accountRepository;
    private final PersonService personService;
    private final StatsService statsService;
    private final RoutineRunService routineRunService;
    private final Clock clock;
    private final TransactionTemplate writeTransaction;
    private final TransactionTemplate readTransaction;

    public WorkoutSetService(WorkoutSetRepository workoutSetRepository, WorkoutSessionRepository workoutSessionRepository,
                              WorkoutSessionService workoutSessionService, ExerciseVisibility exerciseVisibility,
                              AccountRepository accountRepository, PersonService personService, StatsService statsService,
                              RoutineRunService routineRunService, Clock clock,
                              PlatformTransactionManager transactionManager) {
        this.workoutSetRepository = workoutSetRepository;
        this.workoutSessionRepository = workoutSessionRepository;
        this.workoutSessionService = workoutSessionService;
        this.exerciseVisibility = exerciseVisibility;
        this.accountRepository = accountRepository;
        this.personService = personService;
        this.statsService = statsService;
        this.routineRunService = routineRunService;
        this.clock = clock;
        this.writeTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction.setReadOnly(true);
    }

    // Logs into the person's auto-managed live session: reuses it, auto-closes and
    // rolls over a stale one, or starts a brand new session -- then bumps
    // last_activity_at. This is the path a live (not retroactive) set always takes, and
    // the ONLY path that computes rest_seconds -- see computeRestSeconds below and the
    // V17 migration for why this must never be done from logSetIntoSession too.
    public LogSetResultDto logLiveSet(AccountAccess access, Long personId, LogSetRequest request) {
        return answeringConcurrentCopies(access, request.idempotencyKey(),
                () -> writeLiveSet(access, personId, request));
    }

    private LogSetResultDto writeLiveSet(AccountAccess access, Long personId, LogSetRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        LogSetResultDto duplicate = findDuplicate(access, request.idempotencyKey());
        if (duplicate != null) {
            return duplicate;
        }
        Account account = accountRepository.getReferenceById(access.accountId());
        // ⚠️ A DURABLE write, so a 404 here discards the set for good. ExerciseVisibility admits
        // everything the person's picker could have offered (their catalogue, plus anything already in
        // their own sets or routines), so a set queued against an exercise they could see still lands.
        // The one accepted gap (Duet loop 3, P1): a set queued against a never-used exercise in the
        // window where the practice turns Private, or its creator stops being an assistant.
        Exercise exercise = exerciseVisibility.requireUsable(access, person.getId(), request.exerciseId());

        // The set's real logging time: the client's timestamp when supplied (so a delayed/offline
        // sync stays accurate), otherwise now. Computed BEFORE getOrCreateLiveSession so a session
        // auto-created right here (the first set of a brand-new workout) is stamped with when the
        // workout actually started, not whenever this replay happened to reach the server.
        Instant loggedAt = request.clientLoggedAt() != null ? request.clientLoggedAt() : clock.instant();
        // A set saved into a routine run follows the run's workout (phase 5): a timed routine's review
        // can be saved days later, and must never land in that day's workout.
        WorkoutSession session = request.routineRun() == null
                ? workoutSessionService.getOrCreateLiveSession(person, loggedAt, request.timeZone())
                : workoutSessionService.sessionForRoutineSet(person,
                        routineRunService.workoutOf(person, request.routineRun()), loggedAt, request.timeZone(),
                        () -> routineRunService.timedStart(person, request.routineRun()));
        // rest_seconds is the gap from the prior set to THIS time, so it stays honest either way
        // (no separate "null on replay" special-case needed).
        Integer restSeconds = computeRestSeconds(session, exercise, loggedAt);
        Measure measure = resolveMeasure(exercise, request.reps(), request.durationSeconds());
        // Only a LIVE set joins a routine run: a set added to a past workout (below) was not done in
        // one, whatever the device was running at the time.
        return insertSetAndDetectPr(person, session, exercise, request.weight(), measure,
                unitOf(request, account), restSeconds, loggedAt, request.idempotencyKey(), request.routineRun(),
                request, SetDistance.of(request.distance(), request.distanceUnit()));
    }

    /**
     * Starts the person's workout when a timed routine starts (phase 5), and opens the routine's run
     * tied to it: a durable write (START_WORKOUT), so it is as lenient as a live set. A workout already
     * open is joined; a start that arrives after a later workout began (queued offline) opens its own,
     * earlier one (WorkoutSessionService#sessionForRoutineSet). A replayed start finds its run already
     * tied and returns that workout. Nothing here refuses but the person guard.
     */
    public WorkoutSessionDto startWorkout(AccountAccess access, Long personId, StartWorkoutRequest request) {
        return writeTransaction.execute(status -> {
            Person person = personService.requireWritablePerson(personId, access);
            LogSetRoutineRun ref = request == null ? null : request.routineRun();
            Instant at = request == null || request.startedAt() == null ? clock.instant() : request.startedAt();
            WorkoutSession session = workoutSessionService.sessionForRoutineSet(person,
                    routineRunService.workoutOf(person, ref), at, request == null ? null : request.timeZone());
            routineRunService.openAtStart(person, session, ref, at);
            return WorkoutSessionDto.from(session);
        });
    }

    // Logs directly into an explicit session (retroactive session, or "editing a past
    // session") -- no auto-start/autoclose/last-activity bookkeeping, matching the
    // design's "editing a past session doesn't touch the live-session machinery" rule.
    // No personId in this endpoint's path -- ownership is enforced via
    // session -> person -> account. rest_seconds is always null here: a set reached
    // through this endpoint is by definition not part of continuous real-time logging
    // (a manual/backfilled session, or an old session being resumed to add a forgotten
    // set), so any created_at gap against a prior set would be meaningless, not just
    // imprecise. See CLAUDE.md's Data Model Notes for the full rationale.
    public LogSetResultDto logSetIntoSession(AccountAccess access, Long sessionId, LogSetRequest request) {
        return answeringConcurrentCopies(access, request.idempotencyKey(),
                () -> writeSetIntoSession(access, sessionId, request));
    }

    private LogSetResultDto writeSetIntoSession(AccountAccess access, Long sessionId, LogSetRequest request) {
        LogSetResultDto duplicate = findDuplicate(access, request.idempotencyKey());
        if (duplicate != null) {
            return duplicate;
        }
        WorkoutSession session = workoutSessionRepository.findByIdAndPerson_Account_Id(sessionId, access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that workout."));
        // Child-id endpoint: the finder proves the session is in this ACCOUNT, not that the caller
        // may write to the PERSON behind it. See WorkoutSessionService.editSession.
        Person person = personService.requireWritablePerson(session.getPerson(), access,
                "We couldn't find that workout.");
        Account account = accountRepository.getReferenceById(access.accountId());
        Exercise exercise = exerciseVisibility.requireUsable(access, person.getId(), request.exerciseId());

        // rest_seconds stays null here (this endpoint is never real-time logging -- see the method
        // doc above), but created_at still honors the client timestamp when supplied.
        Instant loggedAt = request.clientLoggedAt() != null ? request.clientLoggedAt() : clock.instant();
        Measure measure = resolveMeasure(exercise, request.reps(), request.durationSeconds());
        return insertSetAndDetectPr(person, session, exercise, request.weight(), measure,
                unitOf(request, account), null, loggedAt, request.idempotencyKey(), null, null,
                SetDistance.of(request.distance(), request.distanceUnit()));
    }

    // Runs one set write in its own transaction, and answers a copy that lost the race with the set
    // that won it.
    //
    // findDuplicate handles a copy that arrives after the first one committed. Two copies in flight
    // at once -- the client gave up on a slow request and the outbox replayed it while the server was
    // still working, which is what lie-fi produces -- both find nothing, and the second insert hits
    // UX_workout_sets_client_key. That used to answer 503, "having trouble reaching your data", for
    // a set that WAS saved; the outbox replayed it until findDuplicate answered. Now the loser looks
    // up the winner and answers with it, exactly as a later replay would.
    //
    // ⚠️ The violation is caught OUTSIDE the transaction that hit it, which is why these two methods
    // use a TransactionTemplate instead of @Transactional: the failed insert has already marked that
    // transaction rollback-only, so it can't be read from or committed (BillingAuditService
    // .recordIfFirstSeen paid for learning that). The insert blocks on the winner's key lock until
    // the winner commits, so by the time the violation arrives the winner is there to be read.
    //
    // This is a lookup, not a retry: nothing is re-run. If no visible winner is found (the forged-key
    // case findDuplicate describes, or a winner that rolled back), the original error is rethrown.
    private LogSetResultDto answeringConcurrentCopies(AccountAccess access, String idempotencyKey,
                                                      Supplier<LogSetResultDto> write) {
        try {
            return writeTransaction.execute(status -> write.get());
        } catch (DataIntegrityViolationException e) {
            if (!violates(e, CLIENT_KEY_INDEX) && !violates(e, RUN_KEY_INDEX)) {
                throw e;
            }
            LogSetResultDto winner = readTransaction.execute(status -> findDuplicate(access, idempotencyKey));
            if (winner == null) {
                throw e;
            }
            log.info("Answered a concurrent copy of set {} with the copy that saved first", winner.set().id());
            return winner;
        }
    }

    private static boolean violates(DataIntegrityViolationException e, String constraint) {
        return e.getCause() instanceof ConstraintViolationException cve
                && constraint.equalsIgnoreCase(cve.getConstraintName());
    }

    // What this set actually measures, reconciled against what its exercise is tracked in.
    //
    // ⚠️ This must reject as little as possible. shouldRetryWrite treats any 4xx outside {408,429}
    // as terminal, so every rejection here PERMANENTLY DISCARDS a set that may have been sitting in
    // the durable outbox through an entire outage. Only genuinely impossible payloads are refused;
    // one recoverable shape is accepted instead:
    //
    //   Legacy shape -- a duration exercise receiving reps and no durationSeconds. This is what a
    //   client sends when its cached exercise catalog predates V50's conversion of "Plank (sec)"
    //   into a duration exercise, and an offline client holds that cache for its whole outage.
    //   Those numbers already WERE seconds (that is what the "(sec)" in the name meant), so
    //   storing reps as the duration is exact rather than a fudge. Delete this branch once no
    //   client can still hold a pre-V50 catalog.
    private Measure resolveMeasure(Exercise exercise, int reps, Integer durationSeconds) {
        if (!exercise.isDurationTracked()) {
            if (durationSeconds != null) {
                throw new IllegalArgumentException(
                        "%s is tracked in reps, but this set carries a duration".formatted(exercise.getName()));
            }
            return new Measure(reps, null);
        }
        if (durationSeconds != null) {
            if (reps != 0) {
                throw new IllegalArgumentException(
                        "%s is tracked in seconds; a set cannot carry reps as well".formatted(exercise.getName()));
            }
            return new Measure(0, durationSeconds);
        }
        if (reps > 0) {
            return new Measure(0, reps);
        }
        throw new IllegalArgumentException(
                "%s is tracked in seconds, so this set needs a duration".formatted(exercise.getName()));
    }

    // reps is always 0 when durationSeconds is present -- see WorkoutSet and V48.
    private record Measure(int reps, Integer durationSeconds) {
    }

    // If this write's idempotency key already produced a set (a retried or offline-replayed
    // request whose original actually committed), return that set instead of inserting a duplicate.
    // isPR is reported false on the dedup path: the set already exists, so a replay is never itself
    // a new PR. Null/blank key -> no dedup (nothing to key on).
    private LogSetResultDto findDuplicate(AccountAccess access, String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            return null;
        }
        return workoutSetRepository.findByClientKeyAndSession_Person_Account_Id(idempotencyKey, access.accountId())
                // ⚠️ The lookup is ACCOUNT-scoped, and it has to stay that way:
                // UX_workout_sets_client_key (V41) is unique across the whole table, so narrowing
                // the dedup below the scope of the index would let a "not a duplicate" answer walk
                // straight into a unique-constraint violation.
                //
                // What that scope means with more than one login is that a key belonging to
                // ANOTHER person in the household would otherwise be answered with that person's
                // set, its session and its best -- a read of someone else's data through an
                // endpoint that looks like a write. Treat it as no duplicate instead.
                //
                // Residual, and deliberately accepted: the insert that follows will then hit the
                // unique index, answeringConcurrentCopies finds no visible winner either, and the
                // write fails as a 503, which the outbox retries. That is only reachable
                // by forging another person's key -- a client-generated UUID that appears in no
                // response this caller can see -- so it is not a collision anyone reaches by
                // accident. Failing the forger's own write is a better outcome than serving them
                // the row, and better than a terminal 4xx, which would discard a real write.
                // personService.mayWrite, not a local WRITE_OTHER_PEOPLE-or-self: that re-derivation
                // missed the owner's-own-person rule a MANAGER is subject to.
                .filter(existing -> personService.mayWrite(existing.getPerson(), access))
                .map(existing -> {
                    BestDto best = statsService.getBest(existing.getPerson().getId(), existing.getExercise().getId())
                            .orElse(null);
                    return new LogSetResultDto(WorkoutSetDto.from(existing), WorkoutSessionDto.from(existing.getSession()),
                            false, best);
                })
                .orElse(null);
    }

    // Null if this is the first set of this exercise logged in the session (nothing to
    // diff against), otherwise the gap between now and the most recent prior set of the
    // same exercise in the same session -- deliberately scoped to the same exercise, not
    // just the same session, so supersetting into a different exercise between sets
    // doesn't corrupt the number. Uses the injected Clock (not Instant.now()) so this is
    // deterministically testable with a MutableClock, same as WorkoutSessionService's
    // staleness rule -- see RestSecondsTest.
    private Integer computeRestSeconds(WorkoutSession session, Exercise exercise, Instant loggedAt) {
        return workoutSetRepository.findFirstBySession_IdAndExercise_IdOrderByCreatedAtDesc(session.getId(), exercise.getId())
                .map(previous -> (int) Duration.between(previous.getCreatedAt(), loggedAt).getSeconds())
                .orElse(null);
    }

    // The unit the number was in on the screen it was typed on. The household's, for an app that doesn't say or says
    // something else: never a refusal, which would discard a queued set.
    private static String unitOf(LogSetRequest request, Account account) {
        return "lb".equals(request.unit()) || "kg".equals(request.unit()) ? request.unit() : account.getDefaultUnit();
    }

    private LogSetResultDto insertSetAndDetectPr(Person person, WorkoutSession session, Exercise exercise,
                                                  BigDecimal weight, Measure measure, String unit, Integer restSeconds,
                                                  Instant createdAt, String clientKey, LogSetRoutineRun routineRun,
                                                  LogSetRequest timed, SetDistance distance) {
        StatsService.PriorBests before = statsService.getPriorBests(person.getId(), exercise.getId());

        WorkoutSet unsaved = new WorkoutSet(session, person, exercise, weight, measure.reps(), measure.durationSeconds(),
                unit, restSeconds, createdAt, clientKey);
        unsaved.recordDistance(distance);
        if (timed != null) {
            // What a timed routine's review says about the step (phase 5). Normalized, never refused.
            unsaved.recordTimedStep(timed.elapsedSeconds(), timed.clockTimed(), timed.weightNotRecorded(),
                    timed.repsNotRecorded());
        }
        if (routineRun != null) {
            routineRunService.attach(person, session, unsaved, routineRun, createdAt);
        }
        // What the app showed at the tap wins over the step as it is now: the routine may have changed since.
        if (timed != null && timed.warmup() != null) {
            unsaved.setWarmup(timed.warmup());
        }
        WorkoutSet set = workoutSetRepository.save(unsaved);

        // A set that ranks for nothing (a Countdown's time, a weight not recorded) is never a PR, and may
        // leave the exercise with no best at all -- null, never a throw (a 500 would retry for ever).
        boolean isPR = statsService.isRecord(set, before);
        var best = statsService.getBest(person.getId(), exercise.getId()).orElse(null);

        return new LogSetResultDto(WorkoutSetDto.from(set), WorkoutSessionDto.from(session), isPR, best);
    }

    // Sets already logged into a specific session for a specific exercise, in the order
    // logged -- backs the Log tab's "Set 1 / Set 2..." list so each row can be tapped
    // to edit or removed individually (the history/summary views only carry aggregate
    // weight/reps, not set ids).
    @Transactional(readOnly = true)
    public java.util.List<WorkoutSetDto> listForSessionAndExercise(AccountAccess access, Long sessionId, Long exerciseId) {
        WorkoutSession session = workoutSessionRepository.findByIdAndPerson_Account_Id(sessionId, access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that workout."));
        // Read, so visible rather than writable -- a member may look at a workout they can see.
        personService.requireVisiblePerson(session.getPerson(), access, "We couldn't find that workout.");
        return workoutSetRepository.findBySession_IdAndExercise_IdOrderByCreatedAtAsc(sessionId, exerciseId).stream()
                .map(WorkoutSetDto::from)
                .toList();
    }

    @Transactional
    public WorkoutSetDto editSet(AccountAccess access, Long setId, EditSetRequest request) {
        WorkoutSet set = workoutSetRepository.findByIdAndSession_Person_Account_Id(setId, access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that set."));
        // Child-id endpoint: the finder proves the set is in this ACCOUNT, not that the caller may
        // write to the PERSON behind it. See WorkoutSessionService.editSession.
        personService.requireWritablePerson(set.getPerson(), access, "We couldn't find that set.");
        // Same reconciliation (and the same leniency) as a create -- an edit is a separate durable
        // write that can sit in the outbox just as long, so a rejection here loses it just as
        // permanently. restSeconds is deliberately untouched: it records what actually happened.
        Measure measure = resolveMeasure(set.getExercise(), request.reps(), request.durationSeconds());
        if (request.weight() != null && request.weight().signum() > 0) {
            set.weightRecorded();
        }
        if (measure.reps() > 0 || measure.durationSeconds() != null) {
            set.repsRecorded();
        }
        set.setWeight(request.weight());
        set.setReps(measure.reps());
        set.setDurationSeconds(measure.durationSeconds());
        // Absent, or not a distance: the stored one stays (EditSetRequest). 0 is an ask to clear it.
        SetDistance distance = SetDistance.of(request.distance(), request.distanceUnit());
        if (distance != null || (request.distance() != null && request.distance().signum() == 0)) {
            set.recordDistance(distance);
        }
        // Absent leaves the mark alone, as with distance (EditSetRequest).
        if (request.warmup() != null) {
            set.setWarmup(request.warmup());
        }
        return WorkoutSetDto.from(set);
    }

    @Transactional
    public void deleteSet(AccountAccess access, Long setId) {
        WorkoutSet set = workoutSetRepository.findByIdAndSession_Person_Account_Id(setId, access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that set."));
        personService.requireWritablePerson(set.getPerson(), access, "We couldn't find that set.");
        workoutSetRepository.delete(set);
    }

}
