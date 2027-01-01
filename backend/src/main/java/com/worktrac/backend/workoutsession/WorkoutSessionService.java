package com.worktrac.backend.workoutsession;

import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.common.ServiceUnavailableException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeSet;
import java.util.function.Supplier;

@Service
public class WorkoutSessionService {

    private static final Logger log = LoggerFactory.getLogger(WorkoutSessionService.class);

    // A session is treated as over if its last logged set was more than 8 hours ago --
    // measured from last_activity_at, not started_at, so a long-running live session
    // doesn't get incorrectly auto-closed mid-workout.
    public static final Duration AUTOCLOSE = Duration.ofHours(8);

    private final WorkoutSessionRepository workoutSessionRepository;
    private final HistoryMonths historyMonths;
    private final HistoryFingerprints historyFingerprints;
    private final PersonService personService;
    private final SubscriptionService subscriptionService;
    private final Clock clock;

    public WorkoutSessionService(WorkoutSessionRepository workoutSessionRepository, HistoryMonths historyMonths,
                                  HistoryFingerprints historyFingerprints, PersonService personService,
                                  SubscriptionService subscriptionService, Clock clock) {
        this.workoutSessionRepository = workoutSessionRepository;
        this.historyMonths = historyMonths;
        this.historyFingerprints = historyFingerprints;
        this.personService = personService;
        this.subscriptionService = subscriptionService;
        this.clock = clock;
    }

    // Looks up the live session for a person, transparently closing it first if stale.
    // Used both by the read-only "GET .../sessions/live" endpoint and internally by
    // WorkoutSetService when resolving where a live-logged set should land.
    @Transactional
    public Optional<WorkoutSession> getLiveSession(Person person) {
        Optional<WorkoutSession> active = workoutSessionRepository.findFirstByPerson_IdAndEndedAtIsNull(person.getId());
        if (active.isEmpty()) {
            return Optional.empty();
        }
        WorkoutSession session = active.get();
        if (Duration.between(session.getLastActivityAt(), Instant.now(clock)).compareTo(AUTOCLOSE) > 0) {
            session.setEndedAt(session.getLastActivityAt());
            return Optional.empty();
        }
        return Optional.of(session);
    }

    // Resolves the session a live-logged set should attach to: reuses the active
    // session (bumping last_activity_at), auto-closes and replaces a stale one, or
    // starts a brand new session if none exists. No client timestamp available here --
    // falls back to the server clock, matching every caller before offline replay
    // needed to honor an original client-side start time.
    @Transactional
    public WorkoutSession getOrCreateLiveSession(Person person, String timeZone) {
        return getOrCreateLiveSession(person, null, timeZone);
    }

    // Same as above, for a set done at clientLoggedAt, which can be long before now: a phone that was
    // offline sends its sets when it is back. ⚠️ Where it goes is judged by the time of the SET, never by
    // the time it arrived. Judged by arrival, five sets of one workout that arrived ten hours later became
    // five workouts (each opened one that was already too old to join), and a workout whose sets arrived
    // late stayed open into the next morning's.
    //
    // One rule, both ways: more than AUTOCLOSE between a set and a workout, and they are not one workout.
    //
    // ⚠️ ONE LIVE SESSION PER PERSON is decided here by "find one, else create one", and two
    // requests doing that at once both find none and both create -- two open sessions, the second
    // never closed (findFirstByPerson_IdAndEndedAtIsNull only ever sees one of them), and the
    // person's sets split between them. Concurrent first sets for one person are ordinary: two
    // replicas, two family devices, or an offline queue draining while another set is logged. So
    // the person row is locked first, and the check-then-create runs one request at a time per
    // person. Sets for DIFFERENT people never wait on each other. LiveSessionConcurrencyTest pins it.
    //
    // `timeZone` is the one sent with this set, and only a workout created here takes it: a workout keeps the
    // zone it started in, however far away its next set is logged.
    @Transactional
    public WorkoutSession getOrCreateLiveSession(Person person, Instant clientLoggedAt, String timeZone) {
        workoutSessionRepository.lockPersonForLiveSession(person.getId());
        Instant now = Instant.now(clock);
        Instant at = clientLoggedAt == null || clientLoggedAt.isAfter(now) ? now : clientLoggedAt;
        Optional<WorkoutSession> open = workoutSessionRepository.findFirstByPerson_IdAndEndedAtIsNull(person.getId());
        if (open.isPresent() && !at.isBefore(open.get().getStartedAt().minus(AUTOCLOSE))) {
            WorkoutSession session = open.get();
            if (!at.isAfter(session.getLastActivityAt().plus(AUTOCLOSE))) {
                if (at.isAfter(session.getLastActivityAt())) {
                    session.setLastActivityAt(at);
                }
                return session;
            }
            session.setEndedAt(session.getLastActivityAt());
            open = Optional.empty();
        }
        // Still going only if it is recent, and no later workout is open: that one is the live one.
        boolean over = open.isPresent() || Duration.between(at, now).compareTo(AUTOCLOSE) > 0;
        WorkoutSession session = workoutLeftOpen(person, at)
                .orElseGet(() -> workoutSessionRepository.save(new WorkoutSession(person, at, false, timeZone)));
        if (at.isAfter(session.getLastActivityAt())) {
            session.setLastActivityAt(at);
        }
        session.setEndedAt(over ? session.getLastActivityAt() : null);
        return session;
    }

    // A workout nobody ended: closed at its last set because hours had passed since (its end IS that set),
    // so a later-arriving set of the same workout still belongs in it. An End tapped by a person is after
    // the last set, and a workout logged afterwards or imported is not one that sets arrive for.
    private Optional<WorkoutSession> workoutLeftOpen(Person person, Instant at) {
        return workoutSessionRepository
                .findFirstByPerson_IdAndStartedAtLessThanEqualOrderByStartedAtDesc(person.getId(), at)
                .filter(session -> !session.isManual() && session.getImportBatchId() == null)
                .filter(session -> session.getLastActivityAt().equals(session.getEndedAt()))
                .filter(session -> !at.isAfter(session.getLastActivityAt().plus(AUTOCLOSE)));
    }

    /**
     * Where a set saved into a routine run lands (phase 5), and where a timed routine's start opens or
     * joins its workout. Nate, Dec 7: "a routine that was completed days in the past shouldn't be saved
     * to the current day's workout." A timed routine's sets are saved from its review, which may sit on
     * the device for days, so "the live workout" is the wrong answer for them:
     *
     * <ol>
     *   <li>The run's own workout ({@code runSessionId}, V144), whenever the set falls within it -- before
     *       it went stale. An ended workout is stretched to the set's time; a live one counts the set
     *       as activity. This is the ordinary case: the start opened the workout, every set follows it.</li>
     *   <li>Otherwise the live workout, unless the set happened BEFORE that workout began: then it was
     *       done in an earlier workout of its own, which is opened at the set's time, already ended
     *       unless it is still recent enough to be live.</li>
     *   <li>Otherwise the workout nobody ended that it was done in, as for a set with no routine
     *       ({@link #workoutLeftOpen}): the sets of one workout arrive together, hours late.</li>
     *   <li>Otherwise a new workout at the set's time, as {@link #getOrCreateLiveSession} always did.</li>
     * </ol>
     *
     * Runs under the same person lock as {@link #getOrCreateLiveSession}, so one person never ends up
     * with two open workouts. A set with no run never comes here.
     */
    @Transactional
    public WorkoutSession sessionForRoutineSet(Person person, Long runSessionId, Instant at, String timeZone) {
        return sessionForRoutineSet(person, runSessionId, at, timeZone, () -> null);
    }

    /**
     * The same, for a set: {@code timedStart} says when its routine began if that routine is timed, else null. It
     * is asked only when this set opens a workout, which then starts there (see {@link #startOfNew}).
     */
    @Transactional
    public WorkoutSession sessionForRoutineSet(Person person, Long runSessionId, Instant at, String timeZone,
                                               Supplier<Instant> timedStart) {
        workoutSessionRepository.lockPersonForLiveSession(person.getId());
        Instant now = Instant.now(clock);
        Instant loggedAt = at == null || at.isAfter(now) ? now : at;
        if (runSessionId != null) {
            WorkoutSession own = workoutSessionRepository.findByIdAndPerson_Id(runSessionId, person.getId()).orElse(null);
            if (own != null) {
                if (own.getEndedAt() == null) {
                    getLiveSession(person); // closes it here if it went stale, as any read would
                }
                Instant last = own.getEndedAt() != null ? own.getEndedAt() : own.getLastActivityAt();
                if (!loggedAt.isAfter(last.plus(AUTOCLOSE))) {
                    if (own.getEndedAt() == null) {
                        own.setLastActivityAt(now);
                    } else if (loggedAt.isAfter(own.getEndedAt())) {
                        // Closed at its last set, not by anybody: this is its last set now, and what arrives after
                        // it (the next exercise, the End) still finds the workout by the two being one time.
                        if (own.getLastActivityAt().equals(own.getEndedAt())) {
                            own.setLastActivityAt(loggedAt);
                        }
                        own.setEndedAt(loggedAt);
                    }
                    return own;
                }
            }
        }
        Optional<WorkoutSession> live = getLiveSession(person);
        if (live.isPresent() && !loggedAt.isBefore(live.get().getStartedAt())) {
            live.get().setLastActivityAt(now);
            return live.get();
        }
        // No live workout, or one that began after this set was done: it belongs to an earlier one, which arrives late
        // together with it, or needs opening.
        boolean over = live.isPresent() || Duration.between(loggedAt, now).compareTo(AUTOCLOSE) > 0;
        Optional<WorkoutSession> leftOpen = workoutLeftOpen(person, loggedAt);
        if (leftOpen.isPresent()) {
            WorkoutSession session = leftOpen.get();
            if (loggedAt.isAfter(session.getLastActivityAt())) {
                session.setLastActivityAt(loggedAt);
            }
            session.setEndedAt(over ? session.getLastActivityAt() : null);
            return session;
        }
        WorkoutSession earlier = new WorkoutSession(person, startOfNew(person, timedStart.get(), loggedAt), false, timeZone);
        earlier.setLastActivityAt(loggedAt);
        if (over) {
            earlier.setEndedAt(loggedAt);
        }
        return workoutSessionRepository.save(earlier);
    }

    /**
     * When a workout that a routine's set opens began. A timed routine's workout starts when the routine did (Nate,
     * Dec 7), and a start on the iPhone says so itself (START_WORKOUT). One started on the Apple Watch sends no
     * start, and its sets can reach the server from a locked iPhone before the page has heard of the routine, so its
     * first saved set opened the workout at the END of the first step (Nate, 2026-12-29: saved slightly short).
     * The set already names the routine's start, so the workout takes it.
     *
     * <p>Only for a workout being opened here: one that exists never moves. And only a start that can be right:
     * before the set, within {@link #AUTOCLOSE} of it (further apart they are not one workout, by the rule above),
     * and after the workout before it ended, so two workouts never overlap on a device with a wrong clock.
     * Otherwise the set's own time, as it always was.
     */
    private Instant startOfNew(Person person, Instant routineStart, Instant loggedAt) {
        if (routineStart == null || !routineStart.isBefore(loggedAt) || routineStart.isBefore(loggedAt.minus(AUTOCLOSE))) {
            return loggedAt;
        }
        boolean insideTheOneBefore = workoutSessionRepository
                .findFirstByPerson_IdAndStartedAtLessThanEqualOrderByStartedAtDesc(person.getId(), loggedAt)
                .map(before -> before.getEndedAt() != null ? before.getEndedAt() : before.getLastActivityAt())
                .filter(end -> !routineStart.isAfter(end))
                .isPresent();
        return insideTheOneBefore ? loggedAt : routineStart;
    }

    @Transactional(readOnly = true)
    public Optional<WorkoutSessionDto> getLiveSessionDto(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        return getLiveSession(person).map(WorkoutSessionDto::from);
    }

    /**
     * Ends the live workout at the time End was tapped on the device, kept between the workout's
     * start and now -- the way a routine run's end is (RoutineRunService#end). It was the time the
     * request ARRIVED, so a workout ended with no signal ran in History until the device came back
     * (hours, for an End queued in a basement), and even online the length grew by the round trip:
     * History's routine line said "2 min" for a run Routine complete called "1 min" (2a's test pass).
     * No time (an older build) is now, as before.
     */
    @Transactional
    public void endWorkout(AccountAccess access, Long personId, Instant endedAt) {
        Person person = personService.requireWritablePerson(personId, access);
        Instant now = Instant.now(clock);
        Instant at = endedAt == null || endedAt.isAfter(now) ? now : endedAt;
        Optional<WorkoutSession> live = getLiveSession(person);
        // ⚠️ An End can be for an earlier workout than the one open now. It arrives late from a phone that was
        // offline, and twice from one that never heard the answer, with the next workout already begun.
        if (live.isEmpty() || at.isBefore(live.get().getStartedAt())) {
            Optional<WorkoutSession> earlier = workoutLeftOpen(person, at);
            earlier.ifPresent(session -> endedByAPerson(session, at));
            if (earlier.isPresent() || alreadyEndedAt(person, at)) return;
        }
        // Still before its start with no workout it could be for: that device's clock is behind.
        live.ifPresent(session -> endedByAPerson(session, at.isBefore(session.getStartedAt()) ? session.getStartedAt() : at));
    }

    // An end AT the last set means nobody ended it (workoutLeftOpen), and the next set would reopen it. So an
    // End tapped that same instant, or put there because two devices' clocks disagree, leaves the set just before.
    private static void endedByAPerson(WorkoutSession session, Instant at) {
        session.setEndedAt(at);
        // Within a millisecond, not equal: the database has already rounded the set's time.
        if (Duration.between(session.getLastActivityAt(), at).abs().toMillis() < 1) {
            session.setLastActivityAt(at.minusMillis(1));
        }
    }

    private boolean alreadyEndedAt(Person person, Instant at) {
        return workoutSessionRepository
                .findFirstByPerson_IdAndStartedAtLessThanEqualOrderByStartedAtDesc(person.getId(), at)
                .filter(session -> session.getEndedAt() != null && !session.getEndedAt().isBefore(at))
                .isPresent();
    }

    @Transactional
    public WorkoutSessionDto createPastSession(AccountAccess access, Long personId, Instant startedAt, String timeZone) {
        Person person = personService.requireWritablePerson(personId, access);
        if (startedAt.isAfter(Instant.now(clock))) {
            throw new IllegalArgumentException("A workout can't start in the future.");
        }
        WorkoutSession session = new WorkoutSession(person, startedAt, true, timeZone);
        session.setEndedAt(startedAt); // point-in-time marker until sets are logged into it
        return WorkoutSessionDto.from(workoutSessionRepository.save(session));
    }

    // No personId in this endpoint's path -- ownership is enforced purely via
    // session -> person -> account, since there is no client-supplied personId to
    // cross-check against at all here.
    @Transactional
    public WorkoutSessionDto editSession(AccountAccess access, Long sessionId, Instant newStartedAt, Instant newEndedAt) {
        WorkoutSession session = workoutSessionRepository.findByIdAndPerson_Account_Id(sessionId, access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that workout."));
        // Child-id endpoint. The finder above proves the session is in this ACCOUNT, which was the
        // entire boundary while an account had exactly one login -- it says nothing about whether
        // the caller may write to the PERSON behind it. Without this, a member could edit a
        // sibling's workout by its id alone, having been correctly refused the personId route.
        // The message stays the session's, not the person's: from here that is what was asked for.
        personService.requireWritablePerson(session.getPerson(), access, "We couldn't find that workout.");
        if (newStartedAt == null && newEndedAt == null) {
            throw new IllegalArgumentException("Send a new start or end time for the workout.");
        }

        if (newStartedAt != null) {
            Instant now = Instant.now(clock);
            if (newStartedAt.isAfter(now)) {
                throw new IllegalArgumentException("A workout can't start in the future.");
            }
            Duration delta = Duration.between(session.getStartedAt(), newStartedAt);
            // The workout moves and keeps its length: its end moves by the same amount, rather than
            // collapsing to the new start and silently erasing how long the workout took. Its sets
            // keep their own times. A set's time only orders the sets: nothing shows it beside the
            // workout's times, and an export carries the workout's start and end on every row, so
            // an import never has to infer them from the sets.
            if (session.getEndedAt() != null) {
                Instant movedEnd = session.getEndedAt().plus(delta);
                // An end sent with the start replaces the carried one, and is checked below instead.
                if (newEndedAt == null && movedEnd.isAfter(now)) {
                    throw new IllegalArgumentException("A workout can't end in the future.");
                }
                session.setEndedAt(movedEnd);
            }
            // last_activity_at is when a set was last logged, which a new start does not change. It
            // used to move by the same amount, and moving a workout still in progress back by more
            // than AUTOCLOSE then closed it on the next read. It only has to stay at or after the
            // start, because an auto-close ends the workout AT it.
            if (session.getLastActivityAt().isBefore(newStartedAt)) {
                session.setLastActivityAt(newStartedAt);
            }
            session.setStartedAt(newStartedAt);
        }
        if (newEndedAt != null) {
            session.setEndedAt(checkedEnd(session, newEndedAt));
        }
        return WorkoutSessionDto.from(session);
    }

    /**
     * Deletes a finished workout with everything in it: its sets and exercise notes go with the row
     * (ON DELETE CASCADE), and records and Trends are derived from sets, so they follow. A routine run
     * saved into it keeps its row, but a run with no sets counts as not done. A workout still going is
     * refused: sets may be on their way to it, and the session bar is open on it.
     */
    @Transactional
    public void deleteSession(AccountAccess access, Long sessionId) {
        WorkoutSession session = workoutSessionRepository.findByIdAndPerson_Account_Id(sessionId, access.accountId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that workout."));
        // Both checks, for the reason in editSession.
        personService.requireWritablePerson(session.getPerson(), access, "We couldn't find that workout.");
        if (session.getEndedAt() == null) {
            throw new ConflictException("This workout is still going. End it first, then delete it.");
        }
        workoutSessionRepository.delete(session);
    }

    // The longest a workout's end may be set to after its start. Long enough for any real session
    // (and for one that runs past midnight, which the app's end field allows); short enough that a
    // typo can't stretch one workout across days of History's calendar and date search.
    static final Duration MAX_EDITED_LENGTH = Duration.ofHours(24);

    /**
     * A person correcting when a finished workout ended -- the End tap that came late, or a past
     * workout logged afterwards, which has no length until someone gives it one. Only the end moves:
     * the sets, the start and last_activity_at stay as they are (an ended workout's activity time
     * is read by nothing). The end may equal the start, which is how a past workout with no length
     * is stored, so clearing the end is the same request.
     *
     * Refused rather than adjusted, unlike the End tap's clamp: this is a gated write with nobody
     * waiting on a queue, and quietly saving a different time than the one typed is worse than
     * saying why it can't be saved.
     */
    private Instant checkedEnd(WorkoutSession session, Instant endedAt) {
        if (session.getEndedAt() == null) {
            throw new ConflictException("This workout is still going. End it first, then change when it ended.");
        }
        if (endedAt.isBefore(session.getStartedAt())) {
            throw new IllegalArgumentException("A workout can't end before it starts.");
        }
        if (endedAt.isAfter(Instant.now(clock))) {
            throw new IllegalArgumentException("A workout can't end in the future.");
        }
        if (Duration.between(session.getStartedAt(), endedAt).compareTo(MAX_EDITED_LENGTH) > 0) {
            throw new IllegalArgumentException("A workout can't be longer than 24 hours.");
        }
        return endedAt;
    }

    // All of a person's sessions, most recent first, each showing the exercises/sets
    // done in it (grouped in first-seen order within the session, not necessarily
    // chronological). Sessions with zero sets logged (e.g. an abandoned retroactive
    // session) are excluded, matching the design's History tab.
    //
    // The app itself reads History through syncHistory below; this is the same builder with every
    // month flattened, kept for API readers and any installed client that predates the sync.
    //
    // The Free-tier window is a READ FILTER and nothing else -- every row stays in the database,
    // which is what makes "nothing is deleted, ever" true and makes re-subscribing restore the full
    // history in a single round trip.
    @Transactional(readOnly = true)
    public List<HistorySessionDto> getHistory(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        Instant floor = subscriptionService.historyFloor(access.accountId());
        return historyMonths.load(person.getId(), floor, null, null).values().stream()
                .flatMap(month -> month.sessions().stream())
                .toList();
    }

    // History, sent a month at a time and only for the months the client does not already hold.
    //
    // `have` is the client's month -> fingerprint map. The reply lists every month the client should
    // end up with, and carries content only for those whose fingerprint differs; a month the client
    // holds that is not listed is gone. Three steps, and the third is what makes the reply safe to
    // trust even while writes land mid-request:
    //
    //   1. Which months differ -- one aggregate query, no month is built (HistoryFingerprints).
    //   2. Load the months spanning those, in ONE statement, each month's fingerprint derived from the
    //      very rows that built it (HistoryMonths), so content and fingerprint can never disagree.
    //   3. Re-check every month the client will KEEP. A write that moved a workout out of a month we
    //      loaded into one we did not would otherwise leave it in neither on the device (or in both).
    //      If any kept month changed, answer 503 and let the client's ordinary query retry ask again
    //      -- deliberately not a retry loop here (backend-core.md: no backend retries).
    //
    // Nothing is loaded at all when nothing differs, which is the common case: a reload, a warm, a
    // refetch after a write on another person.
    @Transactional(readOnly = true)
    public HistorySyncDto syncHistory(AccountAccess access, Long personId, Map<String, String> have) {
        return syncHistory(access, personId, have, null, null, null);
    }

    @Transactional(readOnly = true)
    public HistorySyncDto syncHistory(AccountAccess access, Long personId, Map<String, String> have,
                                      List<Long> sessions, List<Instant> at) {
        return syncHistory(access, personId, have, sessions, at, null);
    }

    // `audit` is the rolling check (HistorySyncRequest#audit): on an ORDINARY sync, the requested
    // months that still exist come back in full in `audited`, whatever their fingerprint, so the
    // client can compare them with its own copy -- the one way it can ever notice a month whose
    // fingerprint matches while its content does not. It costs one month's load, not a full History.
    @Transactional(readOnly = true)
    public HistorySyncDto syncHistory(AccountAccess access, Long personId, Map<String, String> have,
                                      List<Long> sessions, List<Instant> at, List<String> audit) {
        Map<String, String> held = have == null ? Map.of() : have;
        SyncTiming timing = new SyncTiming(personId, held.size());
        Person person = personService.requireVisiblePerson(personId, access);
        Instant floor = subscriptionService.historyFloor(access.accountId());
        timing.prepared();

        // A device holding nothing -- a new device, a fresh sign-in, an explicit refresh -- gets every
        // month straight from the load, with no fingerprint query before it and no re-check after.
        // Every month differs from "nothing", so the first query could not change what is loaded;
        // and the re-check exists only to protect months the device KEEPS, of which there are none.
        // What is left is one statement, one snapshot -- exactly GET /history -- and a month created
        // mid-request simply arrives on the next sync instead of refusing this one. Each month's
        // fingerprint comes from its own rows, as it always does for a loaded month.
        if (held.isEmpty()) {
            Map<String, HistoryMonths.Month> all = historyMonths.load(person.getId(), floor, null, null);
            timing.loaded(all.size());
            Map<String, HistoryMonthDto> changed = new LinkedHashMap<>();
            all.forEach((month, m) -> changed.put(month, new HistoryMonthDto(m.fingerprint(), m.sessions())));
            timing.done();
            return new HistorySyncDto(List.copyOf(all.keySet()), changed);
        }

        // A SCOPED sync: after a write on this device, only the months of the workouts it touched. No
        // all-months fingerprint query and no re-check: the scoped months are simply loaded -- one
        // small statement, one snapshot -- and each is sent if its fingerprint (derived from its own
        // rows) differs from the one held. A scoped month with no visible workouts left is not
        // listed, so the device drops it. Every other month the device holds is left alone and is
        // re-verified by the next ordinary sync (app open, refocus, the periodic warm, History opening
        // stale): a change made ELSEWHERE in another month reaches this device then rather than
        // now. That delay is the accepted cost (docs/architecture/history-sync.md, "Scoped syncs").
        //
        // The scope is every month the device HOLDS a touched workout in (`at`) plus every month those
        // workouts are in NOW (`sessions`, looked up here). They differ when a workout was moved to
        // another date elsewhere: reloading only the held month would drop it from the device, only
        // the current one would show it twice. The months are worked out HERE -- `at` in UTC, the same
        // month CONVERT(CHAR(7), started_at, 126) gives since started_at is stored in UTC, and the
        // current ones by that CONVERT itself. The client never computes one.
        boolean scoped = (at != null && !at.isEmpty()) || (sessions != null && !sessions.isEmpty());
        if (scoped) {
            TreeSet<YearMonth> scope = new TreeSet<>(Comparator.reverseOrder());
            if (at != null) {
                for (Instant instant : at) {
                    scope.add(YearMonth.from(instant.atOffset(ZoneOffset.UTC)));
                }
            }
            if (sessions != null && !sessions.isEmpty()) {
                scope.addAll(historyMonths.monthsOf(person.getId(), sessions));
            }
            Map<String, HistoryMonths.Month> loaded = historyMonths.loadMonths(person.getId(), floor, scope);
            timing.loaded(loaded.size());
            Map<String, HistoryMonthDto> changed = new LinkedHashMap<>();
            loaded.forEach((month, m) -> {
                if (!m.fingerprint().equals(held.get(month))) {
                    changed.put(month, new HistoryMonthDto(m.fingerprint(), m.sessions()));
                }
            });
            timing.done();
            return new HistorySyncDto(List.copyOf(loaded.keySet()), changed,
                    scope.stream().map(YearMonth::toString).toList());
        }

        Map<String, String> current = historyFingerprints.forPerson(person.getId(), floor);
        timing.fingerprinted();
        List<String> differing = current.entrySet().stream()
                .filter(e -> !e.getValue().equals(held.get(e.getKey())))
                .map(Map.Entry::getKey)
                .toList();
        if (differing.isEmpty()) {
            Map<String, HistoryMonthDto> audited = audited(person, floor, audit, current.keySet(), Map.of());
            timing.done();
            return new HistorySyncDto(List.copyOf(current.keySet()), Map.of(), null, audited);
        }

        // `current` is newest first, so the first differing month is the newest and the last the
        // oldest. One contiguous range, filtered below: months in between that did not differ are
        // loaded too but only sent if they changed since step 1, which keeps this one statement.
        YearMonth newest = YearMonth.parse(differing.getFirst());
        YearMonth oldest = YearMonth.parse(differing.getLast());
        Map<String, HistoryMonths.Month> loaded = historyMonths.load(person.getId(), floor,
                oldest.atDay(1).atStartOfDay().toInstant(ZoneOffset.UTC),
                newest.plusMonths(1).atDay(1).atStartOfDay().toInstant(ZoneOffset.UTC));
        timing.loaded(loaded.size());

        Map<String, HistoryMonthDto> changed = new LinkedHashMap<>();
        loaded.forEach((month, m) -> {
            if (!m.fingerprint().equals(held.get(month))) {
                changed.put(month, new HistoryMonthDto(m.fingerprint(), m.sessions()));
            }
        });

        Map<String, String> after = historyFingerprints.forPerson(person.getId(), floor);
        timing.rechecked();
        TreeSet<String> months = new TreeSet<>(Comparator.reverseOrder());
        for (Map.Entry<String, String> e : after.entrySet()) {
            if (loaded.containsKey(e.getKey())) continue;
            if (!Objects.equals(e.getValue(), held.get(e.getKey()))) {
                throw new ServiceUnavailableException("History changed while it was being read. Try again.");
            }
            months.add(e.getKey());
        }
        months.addAll(loaded.keySet());
        Map<String, HistoryMonthDto> audited = audited(person, floor, audit, months, loaded);
        timing.done();
        return new HistorySyncDto(List.copyOf(months), changed, null, audited);
    }

    // The rolling check's months, in full: from this request's own load when it already built one,
    // otherwise ONE more statement for just these months -- each month's fingerprint derived from its
    // own rows, as for every month the server sends. Only months the reply lists (a month the client
    // asked about that no longer exists is simply dropped by the list). Null when none were asked for.
    private Map<String, HistoryMonthDto> audited(Person person, Instant floor, List<String> audit,
                                                 Collection<String> listed, Map<String, HistoryMonths.Month> loaded) {
        if (audit == null || audit.isEmpty()) {
            return null;
        }
        Map<String, HistoryMonthDto> out = new LinkedHashMap<>();
        List<YearMonth> toLoad = new ArrayList<>();
        for (String month : audit) {
            if (!listed.contains(month) || out.containsKey(month)) continue;
            HistoryMonths.Month m = loaded.get(month);
            if (m != null) {
                out.put(month, new HistoryMonthDto(m.fingerprint(), m.sessions()));
            } else {
                toLoad.add(YearMonth.parse(month)); // listed, so it is a month the database produced
            }
        }
        if (!toLoad.isEmpty()) {
            historyMonths.loadMonths(person.getId(), floor, toLoad)
                    .forEach((month, m) -> out.put(month, new HistoryMonthDto(m.fingerprint(), m.sessions())));
        }
        return out;
    }

    // Where a slow History sync spent its time, one line per sync that took longer than SLOW_SYNC.
    // Lower is a 5-DTU database whose per-statement costs cannot be read from here or reproduced
    // locally (docs/incidents/2026-09-25-history-full-sync-pegged-lower-db.md), so the split between
    // the fingerprint query, the load and the re-check is logged where it happens rather than guessed.
    // Durations only -- no History content, and the person by id, as every other log line here.
    // System.nanoTime, not the injected Clock: this measures elapsed time, not a moment.
    private static final Duration SLOW_SYNC = Duration.ofMillis(500);

    private static final class SyncTiming {
        private final long personId;
        private final int held;
        private final long start = System.nanoTime();
        private long mark = start;
        private long prepareMs = -1;
        private long fingerprintMs = -1;
        private long loadMs = -1;
        private long recheckMs = -1;
        private int loadedMonths;

        SyncTiming(long personId, int held) {
            this.personId = personId;
            this.held = held;
        }

        private long lap() {
            long now = System.nanoTime();
            long ms = (now - mark) / 1_000_000;
            mark = now;
            return ms;
        }

        void prepared() {
            prepareMs = lap();
        }

        void fingerprinted() {
            fingerprintMs = lap();
        }

        void loaded(int months) {
            loadMs = lap();
            loadedMonths = months;
        }

        void rechecked() {
            recheckMs = lap();
        }

        void done() {
            long totalMs = (System.nanoTime() - start) / 1_000_000;
            if (totalMs < SLOW_SYNC.toMillis()) return;
            log.info("Slow History sync: personId={} held={} loadedMonths={} prepareMs={} fingerprintMs={} loadMs={} "
                            + "recheckMs={} totalMs={}",
                    personId, held, loadedMonths, prepareMs, fingerprintMs, loadMs, recheckMs, totalMs);
        }
    }

    // The production canary for the one failure the History sync must never have: a device holding a
    // month whose fingerprint matches the server's while its content does not. The sync would call that
    // month unchanged forever -- only the rolling check (`audit`) re-reads it, and that is where the
    // device compares and reports. HistoryFingerprintTest, HistoryConvergenceTest and HistoryConcurrencyTest
    // exist so this never fires; this line is how we would know if one of them missed something.
    //
    // Nothing to fix here -- the audited month has already replaced the device's copy. It is a WARN
    // so it stands out in the logs (docs/architecture/history-sync.md has the query), and it carries
    // month ids only, never workout content.
    @Transactional(readOnly = true)
    public void reportHistoryDrift(AccountAccess access, Long personId, List<String> months) {
        Person person = personService.requireVisiblePerson(personId, access);
        log.warn("History drift: person {} held month(s) {} whose fingerprint matched but whose content did not",
                person.getId(), months);
    }

    // What the Free-tier window is currently hiding from this person, so the three clamped screens
    // (History, PRs, Trends) can say so instead of quietly rendering a partial view.
    //
    // Plus short-circuits with NO QUERY AT ALL: a null floor means nothing is filtered anywhere, so
    // there is nothing to count and nothing to say. Free runs one aggregate -- never a second
    // full-history load.
    //
    // This is a read about billing's effect on data, not a billing gate: it grants nothing, refuses
    // nothing, and a household with no subscription row resolves to Free the same way every other
    // caller of historyFloor does.
    @Transactional(readOnly = true)
    public HistoryWindowDto getHistoryWindow(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        Instant floor = subscriptionService.historyFloor(access.accountId());
        if (floor == null) {
            return HistoryWindowDto.unclamped();
        }
        HiddenHistorySummary hidden = workoutSessionRepository.summarizeHiddenBefore(person.getId(), floor);
        long count = hidden == null || hidden.hiddenSessions() == null ? 0L : hidden.hiddenSessions();
        // The floor is reported even when the count is zero. A Free household with nothing hidden
        // yet still needs the boundary date, so PastSessionModal can warn about an out-of-window
        // date BEFORE the workout is logged rather than after it vanishes.
        return new HistoryWindowDto(floor, (int) count, count == 0 ? null : hidden.earliestHiddenAt());
    }
}
