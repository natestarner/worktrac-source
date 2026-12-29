package com.worktrac.backend.config;

import com.worktrac.backend.account.RosterService;
import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.bodyweight.BodyWeightService;
import com.worktrac.backend.exercise.ExerciseService;
import com.worktrac.backend.exercise.PersonExerciseService;
import com.worktrac.backend.explore.ExploreService;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.person.PersonDto;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.program.ProgramService;
import com.worktrac.backend.routine.RoutineService;
import com.worktrac.backend.tag.TagService;
import com.worktrac.backend.user.AuthService;
import com.worktrac.backend.workoutsession.HistorySyncDto;
import com.worktrac.backend.workoutsession.WorkoutSessionService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

// Runs what the app asks for when it opens ONCE, before a new version takes traffic, so no family is the
// first to wait for it. After a release (or a database restart) the small database has to plan every
// statement again, which took it up to 15 seconds each and used up every connection
// (docs/incidents/2026-12-29-first-open-after-a-release.md).
//
// ⚠️ ADD A READ THE APP MAKES ON OPENING HERE TOO (its list: frontend/src/lib/offlineCacheWarm.js). FirstOpenWarmupTest fails when an app open still has
// something left to plan.
//
// ⚠️ FOR REAL PEOPLE ONLY, the busiest of those active lately. SQL Server plans a statement for whoever runs
// it first and keeps that plan for everyone: one planned for a made-up person with no data is what made the
// routine list slow for months (RoutineListQueryCostTest).
//
// It only reads. Each step runs in a read-only transaction that is always rolled back, so a read that one day
// also writes something still writes nothing here.
//
// It can never hold a release up: readiness turns UP when it finishes OR when the time limit passes, whatever
// state it is in, and a step that fails is logged and skipped. No connection at all ends it at once.
// Its health is in the readiness group only (application.yml): it says nothing about the database.
@Component("firstOpenWarmup")
public class FirstOpenWarmup implements HealthIndicator {

    private static final Logger log = LoggerFactory.getLogger(FirstOpenWarmup.class);

    // What the app warms at once, see MAX_WARMED_PEOPLE (frontend/src/lib/offlineCacheWarm.js).
    private static final int PEOPLE = 6;

    // Who has logged lately, the busiest first. Bounded by the newest workouts, a walk of the primary key from
    // its end, so it costs the same however many workouts there are.
    private static final String LATELY = """
            SELECT r.person_id, p.account_id,
                   (SELECT COUNT(*) FROM workout_sessions w WHERE w.person_id = r.person_id) AS workouts
            FROM (SELECT TOP (20) person_id
                  FROM (SELECT TOP (500) id, person_id FROM workout_sessions ORDER BY id DESC) newest
                  GROUP BY person_id ORDER BY MAX(id) DESC) r
            JOIN people p ON p.id = r.person_id
            ORDER BY workouts DESC, r.person_id
            """;

    private record Active(long personId, long accountId, long workouts) {
    }

    // One plan each: History is planned by how many digits the number of workouts has (HistoryPlanSize), and
    // the Free plan's 90 days are part of the statement.
    private record HistoryKind(int digits, boolean everything) {
    }

    private final Duration limit;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate readAndForget;
    private final AccountMembershipRepository memberships;
    private final AccountAccessService accessService;
    private final AuthService authService;
    private final PersonService personService;
    private final ExerciseService exerciseService;
    private final PersonExerciseService personExerciseService;
    private final TagService tagService;
    private final ExploreService exploreService;
    private final RosterService rosterService;
    private final BodyWeightService bodyWeightService;
    private final RoutineService routineService;
    private final ProgramService programService;
    private final WorkoutSessionService workoutSessionService;
    private final SubscriptionService subscriptionService;
    private final Clock clock;

    private volatile long startedAt;
    private volatile boolean started;
    private volatile boolean finished;

    // Off (zero) unless a profile sets a limit: local dev and the tests have nobody waiting.
    public FirstOpenWarmup(@Value("${app.first-open-warmup.limit:PT0S}") Duration limit, JdbcTemplate jdbc,
                           PlatformTransactionManager transactionManager, AccountMembershipRepository memberships,
                           AccountAccessService accessService, AuthService authService, PersonService personService,
                           ExerciseService exerciseService, PersonExerciseService personExerciseService,
                           TagService tagService, ExploreService exploreService, RosterService rosterService,
                           BodyWeightService bodyWeightService, RoutineService routineService,
                           ProgramService programService, WorkoutSessionService workoutSessionService,
                           SubscriptionService subscriptionService, Clock clock) {
        this.limit = limit;
        this.jdbc = jdbc;
        this.readAndForget = new TransactionTemplate(transactionManager);
        this.readAndForget.setReadOnly(true);
        this.memberships = memberships;
        this.accessService = accessService;
        this.authService = authService;
        this.personService = personService;
        this.exerciseService = exerciseService;
        this.personExerciseService = personExerciseService;
        this.tagService = tagService;
        this.exploreService = exploreService;
        this.rosterService = rosterService;
        this.bodyWeightService = bodyWeightService;
        this.routineService = routineService;
        this.programService = programService;
        this.workoutSessionService = workoutSessionService;
        this.subscriptionService = subscriptionService;
        this.clock = clock;
    }

    @Override
    public Health health() {
        return limit.isZero() || finished || (started && left().isNegative())
                ? Health.up().build() : Health.outOfService().build();
    }

    // On its own thread, so a statement the database never answers cannot keep the application from being ready.
    @EventListener(ApplicationReadyEvent.class)
    void start() {
        if (limit.isZero()) return;
        startedAt = System.nanoTime();
        finished = false;
        started = true;
        Thread.ofPlatform().name("first-open-warmup").daemon().start(this::run);
    }

    void run() {
        try {
            openTheApp();
            log.info("First-open warm-up done in {} ms", elapsed().toMillis());
        } catch (OutOfTime e) {
            log.warn("First-open warm-up stopped at its limit of {}; the first person to open the app pays for the rest", limit);
        } catch (RuntimeException e) {
            log.warn("First-open warm-up gave up after {} ms: {}", elapsed().toMillis(), e.toString());
        } finally {
            finished = true;
        }
    }

    private void openTheApp() {
        List<Active> lately = step("who", () -> jdbc.query(LATELY,
                (rs, i) -> new Active(rs.getLong("person_id"), rs.getLong("account_id"), rs.getLong("workouts"))));
        if (lately == null || lately.isEmpty()) return;

        Map<Long, AccountAccess> owners = new HashMap<>();
        AccountAccess family = owner(owners, lately.getFirst().accountId());
        if (family != null) {
            step("me", () -> authService.me(family, clock.instant())); // a token this new is never renewed
            step("exercises", () -> exerciseService.list(family));
            step("tags", () -> tagService.list(family));
            step("gallery", exploreService::gallery);
            step("roster", () -> rosterService.roster(family, null, null));
            List<PersonDto> people = step("people", () -> personService.list(family));
            for (PersonDto person : people == null ? List.<PersonDto>of() : people.stream().limit(PEOPLE).toList()) {
                step("live workout", () -> workoutSessionService.getLiveSessionDto(family, person.id()));
                step("person's exercises", () -> personExerciseService.listForPerson(family, person.id()));
                step("routines", () -> routineService.list(family, person.id()));
                step("programs", () -> programService.list(family, person.id()));
                step("history window", () -> workoutSessionService.getHistoryWindow(family, person.id()));
                if (person.bodyWeightOn()) step("body weights", () -> bodyWeightService.list(family, person.id()));
            }
        }

        Set<HistoryKind> planned = new HashSet<>();
        for (Active person : lately) {
            AccountAccess access = owner(owners, person.accountId());
            if (access == null) continue;
            Boolean everything = step("plan", () -> subscriptionService.historyFloor(access.accountId()) == null);
            if (everything != null && planned.add(new HistoryKind(Long.toString(person.workouts()).length(), everything))) {
                history(access, person.personId());
            }
        }
    }

    // The three ways the app asks: every month it holds is out of date (after a release that changes History),
    // nothing is and one month is checked again (an ordinary open), and it holds nothing (a new phone).
    private void history(AccountAccess access, long personId) {
        HistorySyncDto all = step("history, out of date",
                () -> workoutSessionService.syncHistory(access, personId, Map.of("none", "none"), null, null, null));
        if (all != null && !all.months().isEmpty()) {
            Map<String, String> held = new HashMap<>();
            all.changed().forEach((month, content) -> held.put(month, content.fp()));
            step("history, up to date", () -> workoutSessionService.syncHistory(access, personId, held, null, null,
                    List.of(all.months().getFirst())));
        }
        step("history, new phone", () -> workoutSessionService.syncHistory(access, personId, Map.of()));
    }

    private AccountAccess owner(Map<Long, AccountAccess> known, long accountId) {
        return known.computeIfAbsent(accountId, id -> step("owner", () -> memberships.findOwners(id).stream().findFirst()
                .flatMap(owner -> memberships.findAccessRow(owner.getUser().getId(), id))
                .flatMap(row -> accessService.resolve(row.userId(), row.accountId(), row.tokenVersion()))
                .orElse(null)));
    }

    // Null when it failed. The statement itself is cancelled at the limit, which gives its connection back.
    private <T> T step(String name, Supplier<T> read) {
        long seconds = left().toSeconds();
        if (seconds < 1) throw new OutOfTime();
        readAndForget.setTimeout((int) seconds);
        try {
            return readAndForget.execute(status -> {
                status.setRollbackOnly();
                return read.get();
            });
        } catch (CannotCreateTransactionException | DataAccessResourceFailureException noDatabase) {
            throw noDatabase;
        } catch (RuntimeException e) {
            if (left().toSeconds() < 1) throw new OutOfTime();
            log.warn("First-open warm-up: \"{}\" failed and is skipped: {}", name, e.toString());
            return null;
        }
    }

    private Duration elapsed() {
        return Duration.ofNanos(System.nanoTime() - startedAt);
    }

    private Duration left() {
        return limit.minus(elapsed());
    }

    private static final class OutOfTime extends RuntimeException {
        OutOfTime() {
            super(null, null, false, false);
        }
    }
}
