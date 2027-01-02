package com.worktrac.backend.stats;

import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.sessionexercisenote.SessionExerciseNote;
import com.worktrac.backend.sessionexercisenote.SessionExerciseNoteRepository;
import com.worktrac.backend.workoutsession.WorkoutSession;
import com.worktrac.backend.workoutsession.WorkoutSessionRepository;
import com.worktrac.backend.workoutset.WorkoutSet;
import com.worktrac.backend.workoutset.WorkoutSetRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

@Service
public class StatsService {

    // Caps how far back "all time" trend ranges reach, so a household with years of
    // history never sends an unbounded number of weekly chart points to the client.
    private static final int MAX_WEEKS = 260;

    // The consistency heatmap always renders a fixed trailing window rather than following the
    // range toggle: at 4wk it would be four columns wide (reads as broken) and at "All" it would
    // be 260 columns (unusable on a phone). Six months is 26 columns of 7 day-squares, which fits
    // an iPhone without scrolling.
    private static final int HEATMAP_DAYS = 182;

    private final WorkoutSetRepository workoutSetRepository;
    private final WorkoutSessionRepository workoutSessionRepository;
    private final SessionExerciseNoteRepository sessionExerciseNoteRepository;
    private final PersonService personService;
    private final EpleyCalculator epleyCalculator;
    private final SubscriptionService subscriptionService;
    // The set-level measures (est.-1RM ranking, top weight) and the session-level one (volume) each
    // have ONE definition, shared with the client through shared/record-rules/. Nothing in this
    // class re-derives them -- see SetMeasures and SessionVolume.
    private final SetMeasures setMeasures;
    private final SessionVolume sessionVolume;
    private final Clock clock;

    public StatsService(WorkoutSetRepository workoutSetRepository, WorkoutSessionRepository workoutSessionRepository,
                         SessionExerciseNoteRepository sessionExerciseNoteRepository,
                         PersonService personService, EpleyCalculator epleyCalculator,
                         SubscriptionService subscriptionService, SetMeasures setMeasures, SessionVolume sessionVolume,
                         Clock clock) {
        this.workoutSetRepository = workoutSetRepository;
        this.workoutSessionRepository = workoutSessionRepository;
        this.sessionExerciseNoteRepository = sessionExerciseNoteRepository;
        this.personService = personService;
        this.epleyCalculator = epleyCalculator;
        this.subscriptionService = subscriptionService;
        this.setMeasures = setMeasures;
        this.sessionVolume = sessionVolume;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ExerciseSummaryDto getSummary(AccountAccess access, Long personId, Long exerciseId, Long excludeSessionId) {
        Person person = personService.requireVisiblePerson(personId, access);
        // ONE load for all four fields. getLastSession and getBest each used to issue their own
        // findByPerson_IdAndExercise_Id; folding the two new measures into a single shared pass
        // means this endpoint now makes FEWER queries than before, not more. See
        // .claude/rules/trends.md: "a new metric folds into one of those passes -- it does not add
        // a fifth findByPerson_Id... call."
        List<WorkoutSet> all = workoutSetRepository.loadExerciseChronologically(person.getId(), exerciseId);

        LastSessionDto lastSession = buildLastSession(all, person.getId(), exerciseId, excludeSessionId).orElse(null);
        BestDto best = bestSet(all).map(this::toBestDto).orElse(null);
        int bodyweightReps = mostBodyweightReps(all);
        // Every record and volume below reads only sets whose weight was recorded (phase 5): "Last
        // time" above shows what was done, but an unknown weight ranks for nothing and adds no volume.
        all = weighed(all);

        // ⚠️ Deliberately asymmetric exclusion -- see ExerciseSummaryDto's header for the full
        // reasoning. heaviestWeightLb is all-time INCLUDING today (a set PR beats everything
        // before it, and earlier sets today are before it); bestSessionVolume EXCLUDES the
        // session in view, or the record chases itself and re-fires on every subsequent set.
        //
        // The volume KIND, though, is decided over every set including today's: it is a property
        // of the exercise, and the client merges it with the sets it holds that have not synced.
        SessionVolume.Kind volumeKind = all.isEmpty() ? null
                : sessionVolume.kindOf(all.get(0).getExercise().isDurationTracked(), all);
        BigDecimal heaviestWeightLb = null;
        Map<Long, BigDecimal> volumeByOtherSession = new LinkedHashMap<>();
        Map<Long, BigDecimal> loadVolumeByOtherSession = new LinkedHashMap<>();
        for (WorkoutSet s : all) {
            BigDecimal weightLb = setMeasures.weightLb(s);
            // Help is not a weight lifted, so an assisted machine has no top weight.
            if (!s.isAssisted() && (heaviestWeightLb == null || weightLb.compareTo(heaviestWeightLb) > 0)) {
                heaviestWeightLb = weightLb;
            }
            Long sessionId = s.getSession().getId();
            if (excludeSessionId != null && sessionId.equals(excludeSessionId)) {
                continue;
            }
            volumeByOtherSession.merge(sessionId, sessionVolume.setVolume(s, volumeKind), BigDecimal::add);
            loadVolumeByOtherSession.merge(sessionId, sessionVolume.loadVolumeLb(s), BigDecimal::add);
        }
        // `all` is chronological, so the map is too, and a strict `>` leaves a tie with the EARLIER
        // session -- the one that took the record (see ExerciseSummaryDto on bestVolumeSession).
        Long bestVolumeSessionId = null;
        BigDecimal bestSessionVolume = null;
        for (Map.Entry<Long, BigDecimal> entry : volumeByOtherSession.entrySet()) {
            if (bestSessionVolume == null || entry.getValue().compareTo(bestSessionVolume) > 0) {
                bestSessionVolume = entry.getValue();
                bestVolumeSessionId = entry.getKey();
            }
        }
        // A lone earlier session is a baseline, not a record -- no "best" to show beside it. An assisted
        // machine never has one: more help makes more reps easy. Nor is there one while every earlier session counts 0,
        // bodyweight pull-ups before the first with weight: the first of them was called the best.
        BestVolumeSessionDto bestVolumeSession = volumeByOtherSession.size() < 2 || all.get(0).isAssisted()
                || bestSessionVolume == null || bestSessionVolume.signum() <= 0 ? null
                : buildBestVolumeSession(all, bestVolumeSessionId);
        BigDecimal legacyBestSessionVolumeLb = loadVolumeByOtherSession.values().stream()
                .max(BigDecimal::compareTo)
                .orElse(null);

        // heaviestWeightLb and bestSessionVolume go out UNROUNDED: they are thresholds the client
        // compares its own unrounded figures against (a 100 kg set is 220.462 lb on both sides).
        // Rounding them to 0.1 made the online answer differ from the offline fallback, which
        // derives the same thresholds from history without rounding -- a 220.46 lb best, sent as
        // 220.5, hid a 100 kg top-weight record online that the offline path correctly found.
        return new ExerciseSummaryDto(lastSession, best, bodyweightReps > 0 ? bodyweightReps : null, heaviestWeightLb,
                bestSessionVolume, volumeKind == null ? null : volumeKind.wire(),
                scaled(legacyBestSessionVolumeLb), bestVolumeSession,
                DistanceBestDto.of(longestDistance(all)), DistanceBestDto.of(bestPace(all)));
    }

    // Max estimated 1RM across every set ever logged for this person + exercise,
    // regardless of session, compared across units when mixed but displayed in the
    // set's own original unit.
    public Optional<BestDto> getBest(Long personId, Long exerciseId) {
        return bestSet(workoutSetRepository.loadExerciseChronologically(personId, exerciseId))
                .map(this::toBestDto);
    }

    // The sets from the most recent *other* session (excluding excludeSessionId) for
    // this person + exercise, passing over one with no numbers in it (a timed routine saved without
    // any) while an earlier one has some. When the excluded one is a PAST workout being edited, "last"
    // is the one before it, never one done since. The device picks the same way
    // (exerciseSummaryFromHistory.js#deriveLastSession).
    public Optional<LastSessionDto> getLastSession(Long personId, Long exerciseId, Long excludeSessionId) {
        return buildLastSession(workoutSetRepository.loadExerciseChronologically(personId, exerciseId),
                personId, exerciseId, excludeSessionId);
    }

    // The body of getLastSession, over a set list the caller has already loaded, so getSummary can
    // share one load across all four of its fields.
    private Optional<LastSessionDto> buildLastSession(List<WorkoutSet> all, Long personId, Long exerciseId,
                                                      Long excludeSessionId) {
        Instant pastStartedAt = excludeSessionId == null ? null
                : workoutSessionRepository.findByIdAndPerson_Id(excludeSessionId, personId)
                        .filter(session -> session.getEndedAt() != null)
                        .map(WorkoutSession::getStartedAt)
                        .orElse(null);
        List<WorkoutSet> earlier = all.stream()
                .filter(s -> !s.getSession().getId().equals(excludeSessionId))
                .filter(s -> pastStartedAt == null || s.getSession().getStartedAt().isBefore(pastStartedAt))
                .toList();
        Long bestSessionId = null;
        java.time.Instant bestStartedAt = null;
        boolean anyNumbers = earlier.stream().anyMatch(SetMeasures::hasNumbers);
        for (WorkoutSet s : earlier) {
            if (anyNumbers && !SetMeasures.hasNumbers(s)) {
                continue;
            }
            java.time.Instant startedAt = s.getSession().getStartedAt();
            if (bestStartedAt == null || startedAt.isAfter(bestStartedAt)) {
                bestStartedAt = startedAt;
                bestSessionId = s.getSession().getId();
            }
        }
        if (bestSessionId == null) {
            return Optional.empty();
        }
        List<SetSummaryDto> sets = setsOfSession(all, bestSessionId);
        String note = sessionExerciseNoteRepository.findBySession_IdAndExercise_Id(bestSessionId, exerciseId)
                .map(SessionExerciseNote::getNote)
                .orElse(null);
        return Optional.of(new LastSessionDto(bestSessionId, bestStartedAt, sets, note));
    }

    // No note, unlike buildLastSession: the card shows only the last session's, and looking one up
    // here would be a second query on every summary.
    private BestVolumeSessionDto buildBestVolumeSession(List<WorkoutSet> all, Long sessionId) {
        Instant startedAt = all.stream()
                .filter(s -> s.getSession().getId().equals(sessionId))
                .findFirst()
                .map(s -> s.getSession().getStartedAt())
                .orElseThrow();
        return new BestVolumeSessionDto(sessionId, startedAt, setsOfSession(all, sessionId));
    }

    // One session's sets for this exercise, in the order they were logged.
    private static List<SetSummaryDto> setsOfSession(List<WorkoutSet> all, Long sessionId) {
        return all.stream()
                .filter(s -> s.getSession().getId().equals(sessionId))
                .sorted(Comparator.comparing(WorkoutSet::getCreatedAt))
                .map(SetSummaryDto::of)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<PrRowDto> getPrList(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);
        // Chronological, so a tie between two sets is decided the same way here, on the records
        // table and on the device (bestSet).
        List<WorkoutSet> all = workoutSetRepository.loadPersonChronologically(person.getId());

        // The Free-tier window, applied to what is DISPLAYED. Note this is deliberately NOT applied
        // to getPriorBests below, which is what WorkoutSetService asks when deciding
        // whether a new set is a PR: detection reads the person's whole history, so a Free
        // household is never congratulated for beating a 90-day best that is not their real best.
        // Telling someone they set a record they did not set is worse than withholding one.
        Instant floor = subscriptionService.historyFloor(access.accountId());

        Map<Long, List<WorkoutSet>> byExercise = new LinkedHashMap<>();
        for (WorkoutSet s : weighed(all)) {
            if (!SubscriptionService.isVisible(floor, s.getSession().getStartedAt())) continue;
            byExercise.computeIfAbsent(s.getExercise().getId(), k -> new java.util.ArrayList<>()).add(s);
        }

        return byExercise.values().stream()
                // An exercise whose every set ranks for nothing (only Countdown holds) has no record.
                .filter(sets -> bestSet(sets).isPresent())
                .map(sets -> {
                    Exercise exercise = sets.get(0).getExercise();
                    WorkoutSet best = bestSet(sets).orElseThrow();
                    // durationTracked is a property of the exercise (every set of one exercise
                    // shares its measure); bodyweightOnly is "nothing here was ever loaded". The
                    // same two derivations getExerciseRecords makes, deciding the same thing:
                    // which measures must be ABSENT rather than zero.
                    boolean durationTracked = exercise.isDurationTracked();
                    // Help lifted nothing, so an assisted machine counts as never loaded.
                    boolean bodyweightOnly = sets.stream().noneMatch(StatsService::isLoaded);
                    SessionVolume.Kind volumeKind = sessionVolume.kindOf(durationTracked, sets);
                    return new PrRowDto(exercise.getId(), exercise.getName(), toBestDto(best),
                            buildPrMeasures(sets, bodyweightOnly, durationTracked, volumeKind),
                            bodyweightOnly, durationTracked, volumeKind.wire(), latestDistanceUnit(sets));
                })
                .sorted(Comparator.comparing(PrRowDto::exerciseName, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    // The four measures the PRs board can rank by besides est. 1RM, computed in one pass over sets
    // getPrList has ALREADY loaded and grouped. .claude/rules/trends.md: a new metric folds into an
    // existing pass or gets a SQL aggregate -- it does not add another findByPerson_Id... call, and
    // this one adds no query at all.
    //
    // The maths mirrors getExerciseRecords' heaviestWeight / bestSetVolume / bestSessionVolume
    // rather than inventing new comparators. One deliberate difference: totalReps here is the best
    // SESSION rep total, matching EXERCISE_METRICS.totalReps on the chart, NOT getExerciseRecords'
    // most-reps-in-a-SET. The board and the chart have to mean the same thing by "Reps" -- the
    // record picker and the metric switcher are the same five words on two screens.
    private PrMeasuresDto buildPrMeasures(List<WorkoutSet> sets, boolean bodyweightOnly,
                                          boolean durationTracked, SessionVolume.Kind volumeKind) {
        // Best-set volume and the rep total are weight x reps or reps, so a hold (reps always 0)
        // collapses both to zero exactly as a never-loaded exercise collapses best-set volume.
        // Absent beats a column of zeros -- see PrMeasuresDto. Session volume is the exception: it
        // is measured in the exercise's own unit (SessionVolume), so every exercise has one.
        boolean noVolumeMeasure = bodyweightOnly || durationTracked;

        WorkoutSet heaviest = null;
        WorkoutSet bestSetVolume = null;
        Map<Long, BigDecimal> volumeBySession = new LinkedHashMap<>();
        Map<Long, Integer> repsBySession = new LinkedHashMap<>();
        Map<Long, WorkoutSet> anySetInSession = new LinkedHashMap<>();
        // Every set of every session, kept so a session-level record can name the work behind it.
        // Free here -- these are rows getPrList has already loaded and grouped; nothing is queried.
        Map<Long, List<WorkoutSet>> setsBySession = new LinkedHashMap<>();

        for (WorkoutSet s : sets) {
            // On a hold this is "Heaviest load held", so a tie is the longer hold, as in getExerciseRecords.
            if (heaviest == null || isBetter(setMeasures.weightLb(s), durationTracked ? secondsHeld(s) : reps(s),
                    setMeasures.weightLb(heaviest), durationTracked ? secondsHeld(heaviest) : reps(heaviest))) {
                heaviest = s;
            }
            if (bestSetVolume == null || isBetter(setVolumeLb(s), setMeasures.weightLb(s),
                    setVolumeLb(bestSetVolume), setMeasures.weightLb(bestSetVolume))) {
                bestSetVolume = s;
            }
            Long sessionId = s.getSession().getId();
            volumeBySession.merge(sessionId, sessionVolume.setVolume(s, volumeKind), BigDecimal::add);
            repsBySession.merge(sessionId, s.getReps(), Integer::sum);
            anySetInSession.putIfAbsent(sessionId, s);
            setsBySession.computeIfAbsent(sessionId, k -> new ArrayList<>()).add(s);
        }

        return new PrMeasuresDto(
                bodyweightOnly ? null : setMeasure(setMeasures.weightLb(heaviest), heaviest),
                sessionMeasure(volumeBySession, anySetInSession, setsBySession),
                noVolumeMeasure ? null : setMeasure(setVolumeLb(bestSetVolume), bestSetVolume),
                durationTracked ? null : sessionRepMeasure(repsBySession, anySetInSession, setsBySession),
                DistanceBestDto.of(longestDistance(sets)), DistanceBestDto.of(bestPace(sets)));
    }

    // The two distance records, each naming its set: the higher value, then the better other half (the
    // faster of two equal distances, the farther of two equal paces), then the earlier set. Null when
    // no set competes. statsFromHistory.js applies the same rule on the device.
    private static WorkoutSet longestDistance(List<WorkoutSet> sets) {
        WorkoutSet best = null;
        for (WorkoutSet s : sets) {
            Long distance = SetMeasures.distance(s);
            if (distance == null) continue;
            if (best == null || distance > SetMeasures.distance(best)
                    || (distance.equals(SetMeasures.distance(best)) && s.getDurationSeconds() < best.getDurationSeconds())) {
                best = s;
            }
        }
        return best;
    }

    private static WorkoutSet bestPace(List<WorkoutSet> sets) {
        WorkoutSet best = null;
        for (WorkoutSet s : sets) {
            Double speed = SetMeasures.speed(s);
            if (speed == null) continue;
            if (best == null || speed > SetMeasures.speed(best)
                    || (speed.equals(SetMeasures.speed(best)) && SetMeasures.distance(s) > SetMeasures.distance(best))) {
                best = s;
            }
        }
        return best;
    }

    // `sets` are chronological, so the last one with a distance is the latest.
    private static String latestDistanceUnit(List<WorkoutSet> sets) {
        String unit = null;
        for (WorkoutSet s : sets) {
            if (s.getDistanceUnit() != null) unit = s.getDistanceUnit();
        }
        return unit;
    }

    // How many collapsed runs a session-level record's breakdown may carry. A cap rather than the
    // whole session because this rides on the PRs board -- one row per exercise -- which
    // offlineCacheWarm persists to IndexedDB. setCount still reports the true total, so a
    // truncated list can be labelled honestly instead of understating the work.
    //
    // Raised 6 -> 10 when the client's own tighter cap of 3 was removed. That cap existed because
    // the breakdown shared a narrow right-hand column with a value and a chevron, and its "+N more"
    // tail pointed at sets there was no way to reach -- the row is one button that opens a
    // destination chooser, so the tail was not tappable. The caption now takes a full-width line
    // and shows everything sent, which makes THIS the only cap left, and 6 truncated real sessions.
    // Runs are collapsed ("3x155x8" is one run), so 10 covers essentially any real workout while
    // still bounding the cached blob.
    private static final int MAX_PR_BREAKDOWN_RUNS = 10;

    // The work behind a session-level record, with consecutive identical sets collapsed into runs.
    // Chronological (createdAt) so it reads the way the workout was actually done, ramping and all.
    private List<PrSetDto> breakdown(List<WorkoutSet> sessionSets) {
        List<PrSetDto> runs = new ArrayList<>();
        for (WorkoutSet s : sessionSets.stream().sorted(Comparator.comparing(WorkoutSet::getCreatedAt)).toList()) {
            BigDecimal weightLb = setMeasures.weightLb(s).setScale(1, RoundingMode.HALF_UP);
            PrSetDto last = runs.isEmpty() ? null : runs.get(runs.size() - 1);
            boolean sameAsLast = last != null
                    && last.weightLb().compareTo(weightLb) == 0
                    && last.reps() == s.getReps()
                    && java.util.Objects.equals(last.durationSeconds(), s.getDurationSeconds());
            if (sameAsLast) {
                runs.set(runs.size() - 1, new PrSetDto(last.weightLb(), last.reps(), last.durationSeconds(),
                        last.count() + 1));
            } else {
                if (runs.size() >= MAX_PR_BREAKDOWN_RUNS) {
                    // Stop adding NEW runs, but keep folding into the last one -- truncating
                    // mid-run would report a count smaller than the run really was.
                    continue;
                }
                runs.add(new PrSetDto(weightLb, s.getReps(), s.getDurationSeconds(), 1));
            }
        }
        return runs;
    }

    // A set-level measure names the set behind it, the way the est.-1RM records row must -- a
    // number larger than anything you actually lifted reads as a bug without it.
    private PrMeasureDto setMeasure(BigDecimal value, WorkoutSet set) {
        // No breakdown: a set-level measure already names its own set through weightLb/reps.
        return new PrMeasureDto(value.setScale(1, RoundingMode.HALF_UP),
                setMeasures.weightLb(set).setScale(1, RoundingMode.HALF_UP), set.getReps(),
                set.getSession().getStartedAt(), List.of(), 0);
    }

    // A session-level measure carries no single set: weightLb/reps stay null because no one set is
    // the answer, the same shape bestSessionVolume has on RecordEntryDto. What it DOES carry is
    // the whole session's work, collapsed into runs -- see PrSetDto for why.
    private PrMeasureDto sessionMeasure(Map<Long, BigDecimal> valueBySession,
                                        Map<Long, WorkoutSet> anySetInSession,
                                        Map<Long, List<WorkoutSet>> setsBySession) {
        Map.Entry<Long, BigDecimal> best = valueBySession.entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .orElseThrow();
        List<WorkoutSet> sessionSets = setsBySession.getOrDefault(best.getKey(), List.of());
        return new PrMeasureDto(best.getValue().setScale(1, RoundingMode.HALF_UP), null, null,
                anySetInSession.get(best.getKey()).getSession().getStartedAt(),
                breakdown(sessionSets), sessionSets.size());
    }

    private PrMeasureDto sessionRepMeasure(Map<Long, Integer> repsBySession,
                                           Map<Long, WorkoutSet> anySetInSession,
                                           Map<Long, List<WorkoutSet>> setsBySession) {
        Map.Entry<Long, Integer> best = repsBySession.entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .orElseThrow();
        List<WorkoutSet> sessionSets = setsBySession.getOrDefault(best.getKey(), List.of());
        return new PrMeasureDto(BigDecimal.valueOf(best.getValue()), null, null,
                anySetInSession.get(best.getKey()).getSession().getStartedAt(),
                breakdown(sessionSets), sessionSets.size());
    }

    // The sets records and volume read (phase 5): all but warm-ups and those saved with no weight to use,
    // whose 0 is "unknown", not bodyweight. The latter still count as sets, reps, time and workouts (getOverview).
    private static List<WorkoutSet> weighed(List<WorkoutSet> sets) {
        return sets.stream().allMatch(SetMeasures::ranksOnWeight)
                ? sets
                : sets.stream().filter(SetMeasures::ranksOnWeight).toList();
    }

    // THE rule for a record that names one set (SetMeasures#outranks): one with weight on it before reps at
    // bodyweight, then the higher value, then the heavier load, then the earlier set -- `sets` arrive chronologically (workout start, then as logged), so "first
    // wins" is "the earlier workout keeps it". 185x9 and 195x7 both estimate 240.5; the 195 holds
    // it, as the records table's bestEst1rm always did (Epley extrapolates less from fewer reps).
    // A full tie -- repeating your best -- leaves it with the workout that set it, which is also
    // what History's badges say. statsFromHistory.js applies the same rule on the device.
    private Optional<WorkoutSet> bestSet(List<WorkoutSet> sets) {
        WorkoutSet best = null;
        for (WorkoutSet s : sets) {
            if (SetMeasures.ranksOnValue(s) && (best == null || setMeasures.outranks(s, best))) {
                best = s;
            }
        }
        return Optional.ofNullable(best);
    }

    // The most reps in one set at bodyweight, 0 for none: what a bodyweight set is held to, however much
    // weight the exercise's best set has on it.
    private static int mostBodyweightReps(List<WorkoutSet> sets) {
        return sets.stream()
                .filter(s -> SetMeasures.isBodyweightReps(s) && SetMeasures.ranksOnValue(s))
                .mapToInt(WorkoutSet::getReps)
                .max()
                .orElse(0);
    }

    private BestDto toBestDto(WorkoutSet set) {
        // A hold has no est. 1RM -- Epley over 0 reps is meaningless, and labelling seconds as a
        // weight is the "rep count wearing a costume" mistake the bodyweight branch exists to
        // avoid. The record for a hold is its duration, which the DTO carries directly.
        BigDecimal est1rm = set.getDurationSeconds() != null
                ? null
                : epleyCalculator.estimate1RM(set.getWeight(), set.getReps());
        // On an assisted machine it says nothing true, and stays only for a 2.4 app, which would print "null lb"
        // without it. This version shows the help itself (`assisted`).
        return new BestDto(set.getWeight(), set.getReps(), set.getDurationSeconds(), set.getUnit(), est1rm,
                set.getSession().getStartedAt(), set.isAssisted() ? Boolean.TRUE : null);
    }

    // What the next set of an exercise has to beat. WorkoutSetService reads it BEFORE inserting the set.
    public PriorBests getPriorBests(Long personId, Long exerciseId) {
        List<WorkoutSet> sets = workoutSetRepository.loadExerciseChronologically(personId, exerciseId);
        return new PriorBests(bestSet(sets).orElse(null), mostBodyweightReps(sets));
    }

    public record PriorBests(WorkoutSet best, int bodyweightReps) {
    }

    // Whether a set beats everything before it. One at bodyweight is held to the most reps at bodyweight; the
    // first of those on an exercise already done with weight is a starting mark (prDetection.js#beatsPrior).
    public boolean isRecord(WorkoutSet set, PriorBests before) {
        if (!SetMeasures.ranksOnValue(set)) {
            return false;
        }
        if (before.best() == null) {
            return true;
        }
        if (set.isAssisted()) {
            return setMeasures.outranks(set, before.best());
        }
        if (SetMeasures.isBodyweightReps(set)) {
            return before.bodyweightReps() > 0 && set.getReps() > before.bodyweightReps();
        }
        return SetMeasures.isBodyweightReps(before.best())
                || setMeasures.comparableValue(set).compareTo(setMeasures.comparableValue(before.best())) > 0;
    }

    // "Today"/"this week" only mean the same thing to the viewer as to this bucketing if
    // we use their local calendar, not the server's UTC storage zone -- a session logged
    // late evening in a negative-UTC-offset zone would otherwise land on the wrong day.
    // Falls back to UTC for a missing/unrecognized zone rather than failing the request.
    private ZoneId resolveZone(String zone) {
        try {
            return ZoneId.of(zone);
        } catch (DateTimeException | NullPointerException e) {
            return ZoneOffset.UTC;
        }
    }

    // Applies the Free-tier window to a set list before any aggregation. Filtering ONCE at the
    // source is what stops the weekly buckets, the consistency grid and the range totals from ever
    // disagreeing about which sessions count -- three aggregates derived from one filtered list
    // cannot drift, whereas three separate clamps could.
    //
    // Every row is still loaded and every row still exists: this is a read filter, never a delete.
    private List<WorkoutSet> visibleTo(Long accountId, List<WorkoutSet> sets) {
        Instant floor = subscriptionService.historyFloor(accountId);
        if (floor == null) return sets;
        return sets.stream()
                .filter(set -> SubscriptionService.isVisible(floor, set.getSession().getStartedAt()))
                .toList();
    }

    @Transactional(readOnly = true)
    public TrendsOverviewDto getOverview(AccountAccess access, Long personId, int weeks, String zone) {
        Person person = personService.requireVisiblePerson(personId, access);
        int effectiveWeeks = Math.min(Math.max(weeks, 1), MAX_WEEKS);
        ZoneId zoneId = resolveZone(zone);

        LocalDate today = LocalDate.ofInstant(clock.instant(), zoneId);
        LocalDate currentWeekStart = today.with(DayOfWeek.MONDAY);
        LocalDate rangeStart = currentWeekStart.minusWeeks(effectiveWeeks - 1L);

        List<WorkoutSet> loaded = workoutSetRepository.findByPerson_IdOrderByCreatedAtAscIdAsc(person.getId());
        // Volume asks each set's exercise whether its weight is help: all of them in one query, not one each.
        workoutSetRepository.findDistinctExercisesByPerson(person.getId());

        // hasAnyHistory is read from the UNCLAMPED list, deliberately -- it is the one field on this
        // DTO that is all-time rather than range-scoped, and its entire job is separating a
        // brand-new person from a lapsed one so TrendsTab can pick between two different empty
        // states. Deriving it from `all` below made it answer the wrong question for exactly the
        // households it exists to serve: a Free household whose whole training history predates the
        // 90-day window got "No workouts logged yet. Trends will show up here once a few sessions
        // are in the books." -- told they had never trained, by the field added to stop that.
        // See .claude/rules/trends.md and .claude/rules/billing.md (the window is a read filter on
        // DISPLAY; it must never reshape what the app believes about the person).
        boolean hasAnyHistory = !loaded.isEmpty();

        List<WorkoutSet> all = visibleTo(access.accountId(), loaded);

        // Collapse to one entry per session (not per set) so a session with many sets only
        // counts once toward workoutCount, while still summing every set's volume.
        Map<Long, LocalDate> sessionDate = new LinkedHashMap<>();
        Map<Long, BigDecimal> sessionVolumeLb = new LinkedHashMap<>();
        Map<Long, Integer> sessionSetCount = new LinkedHashMap<>();
        Map<Long, Integer> sessionRepCount = new LinkedHashMap<>();
        Map<Long, Integer> sessionHoldSeconds = new LinkedHashMap<>();
        for (WorkoutSet s : all) {
            Long sessionId = s.getSession().getId();
            LocalDate date = LocalDate.ofInstant(s.getSession().getStartedAt(), zoneId);
            sessionDate.putIfAbsent(sessionId, date);
            // A hold carries reps 0, so it contributes 0 volume and 0 reps here with no special
            // case -- that is exactly why reps is 0 rather than null (see WorkoutSet). Its work is
            // counted by sessionHoldSeconds and by the set count instead.
            // Weight x reps, deliberately NOT SessionVolume's per-exercise measure: this sums across
            // exercises, and pounds cannot be added to reps or seconds.
            sessionHoldSeconds.merge(sessionId, SetMeasures.activeSeconds(s), Integer::sum);
            // A warm-up is part of the workout and its time, and of no other total.
            if (!SetMeasures.isWorkingSet(s)) continue;
            sessionVolumeLb.merge(sessionId, sessionVolume.loadVolumeLb(s), BigDecimal::add);
            sessionSetCount.merge(sessionId, 1, Integer::sum);
            sessionRepCount.merge(sessionId, s.getReps(), Integer::sum);
        }

        Map<LocalDate, Integer> workoutCountByWeek = new LinkedHashMap<>();
        Map<LocalDate, BigDecimal> volumeByWeek = new LinkedHashMap<>();
        Map<LocalDate, Integer> setsByWeek = new LinkedHashMap<>();
        Map<LocalDate, Integer> repsByWeek = new LinkedHashMap<>();
        Map<LocalDate, Integer> holdSecondsByWeek = new LinkedHashMap<>();
        for (LocalDate w = rangeStart; !w.isAfter(currentWeekStart); w = w.plusWeeks(1)) {
            workoutCountByWeek.put(w, 0);
            volumeByWeek.put(w, BigDecimal.ZERO);
            setsByWeek.put(w, 0);
            repsByWeek.put(w, 0);
            holdSecondsByWeek.put(w, 0);
        }
        for (Map.Entry<Long, LocalDate> entry : sessionDate.entrySet()) {
            LocalDate weekStart = entry.getValue().with(DayOfWeek.MONDAY);
            if (weekStart.isBefore(rangeStart) || weekStart.isAfter(currentWeekStart)) {
                continue;
            }
            workoutCountByWeek.merge(weekStart, 1, Integer::sum);
            volumeByWeek.merge(weekStart, sessionVolumeLb.getOrDefault(entry.getKey(), BigDecimal.ZERO), BigDecimal::add);
            setsByWeek.merge(weekStart, sessionSetCount.getOrDefault(entry.getKey(), 0), Integer::sum);
            repsByWeek.merge(weekStart, sessionRepCount.getOrDefault(entry.getKey(), 0), Integer::sum);
            holdSecondsByWeek.merge(weekStart, sessionHoldSeconds.getOrDefault(entry.getKey(), 0), Integer::sum);
        }

        List<WeeklyPointDto> weeklyPoints = workoutCountByWeek.entrySet().stream()
                .map(e -> new WeeklyPointDto(e.getKey(), e.getValue(),
                        volumeByWeek.get(e.getKey()).setScale(1, RoundingMode.HALF_UP),
                        setsByWeek.get(e.getKey()), repsByWeek.get(e.getKey()),
                        holdSecondsByWeek.get(e.getKey())))
                .toList();

        // Shared with the trainer roster (WeeklyStreak), so the number a client sees on Trends and
        // the number their trainer sees on the roster cannot disagree. The current-week-in-progress
        // rule lives there. From every workout this person may see, whatever the range on screen.
        Set<LocalDate> weeksTrained = sessionDate.values().stream()
                .map(date -> date.with(DayOfWeek.MONDAY))
                .collect(Collectors.toSet());
        int currentStreakWeeks = WeeklyStreak.consecutiveWeeks(weeksTrained, currentWeekStart);
        // On Free the count can only reach the History window's edge: "13+ weeks", not a number that
        // looks like a streak that began then.
        Instant floor = subscriptionService.historyFloor(access.accountId());
        boolean streakMayBeLonger = floor != null && all.size() < loaded.size()
                && !WeeklyStreak.weekBefore(weeksTrained, currentWeekStart)
                        .isAfter(LocalDate.ofInstant(floor, zoneId).with(DayOfWeek.MONDAY));

        LocalDate thisWindowStart = today.minusDays(29);
        LocalDate lastWindowStart = today.minusDays(59);
        LocalDate lastWindowEnd = today.minusDays(30);
        BigDecimal volumeThisMonthLb = BigDecimal.ZERO;
        BigDecimal volumeLastMonthLb = BigDecimal.ZERO;
        for (WorkoutSet s : all) {
            if (!SetMeasures.isWorkingSet(s)) continue;
            LocalDate date = sessionDate.get(s.getSession().getId());
            if (!date.isBefore(thisWindowStart) && !date.isAfter(today)) {
                volumeThisMonthLb = volumeThisMonthLb.add(sessionVolume.loadVolumeLb(s));
            } else if (!date.isBefore(lastWindowStart) && !date.isAfter(lastWindowEnd)) {
                volumeLastMonthLb = volumeLastMonthLb.add(sessionVolume.loadVolumeLb(s));
            }
        }

        return new TrendsOverviewDto(
                weeklyPoints,
                currentStreakWeeks,
                streakMayBeLonger,
                workoutCountByWeek.getOrDefault(currentWeekStart, 0),
                workoutCountByWeek.getOrDefault(currentWeekStart.minusWeeks(1), 0),
                volumeThisMonthLb.setScale(1, RoundingMode.HALF_UP),
                volumeLastMonthLb.setScale(1, RoundingMode.HALF_UP),
                buildWorkoutDays(sessionDate, sessionSetCount, sessionHoldSeconds, today),
                hasAnyHistory);
    }

    // Days with at least one session in the fixed trailing heatmap window, ascending. Only active
    // days are emitted -- the client draws the blank squares, so six months of 3x/week training is
    // ~78 entries rather than 182.
    private List<WorkoutDayDto> buildWorkoutDays(Map<Long, LocalDate> sessionDate,
                                                  Map<Long, Integer> sessionSetCount,
                                                  Map<Long, Integer> sessionHoldSeconds, LocalDate today) {
        LocalDate windowStart = today.minusDays(HEATMAP_DAYS - 1L);
        Map<LocalDate, int[]> byDay = new TreeMap<>();
        for (Map.Entry<Long, LocalDate> entry : sessionDate.entrySet()) {
            LocalDate date = entry.getValue();
            if (date.isBefore(windowStart) || date.isAfter(today)) {
                continue;
            }
            int[] totals = byDay.computeIfAbsent(date, k -> new int[3]);
            totals[0]++;
            totals[1] += sessionSetCount.getOrDefault(entry.getKey(), 0);
            totals[2] += sessionHoldSeconds.getOrDefault(entry.getKey(), 0);
        }
        return byDay.entrySet().stream()
                .map(e -> new WorkoutDayDto(e.getKey(), e.getValue()[0], e.getValue()[1], e.getValue()[2]))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ExerciseTrendPointDto> getExerciseTrend(AccountAccess access, Long personId, Long exerciseId, int weeks, String zone) {
        Person person = personService.requireVisiblePerson(personId, access);
        int effectiveWeeks = Math.min(Math.max(weeks, 1), MAX_WEEKS);
        ZoneId zoneId = resolveZone(zone);

        LocalDate today = LocalDate.ofInstant(clock.instant(), zoneId);
        LocalDate rangeStart = today.with(DayOfWeek.MONDAY).minusWeeks(effectiveWeeks - 1L);

        // The Free-tier window pulls rangeStart FORWARD -- it clamps the range, deliberately not
        // the set list. Filtering the list instead would starve the running-best seeding below of
        // everything older than the window, so a Free household's lesser set would be re-flagged
        // as a PR on the chart. Same rule as getPrList: detection reads the whole history, only
        // what is DISPLAYED is clamped. Telling someone they set a record they did not set is
        // worse than withholding one.
        Instant floor = subscriptionService.historyFloor(access.accountId());
        if (floor != null) {
            LocalDate floorDate = LocalDate.ofInstant(floor, zoneId);
            if (floorDate.isAfter(rangeStart)) rangeStart = floorDate;
        }

        // Only sets whose weight was recorded (phase 5): the chart plots records and volume.
        List<WorkoutSet> all = weighed(workoutSetRepository.loadExerciseChronologically(person.getId(), exerciseId));
        // Decided over the VISIBLE sets, like getExerciseRecords' and getPrList's, so the chart's
        // "Volume" line is in the same unit as the records table under it and the board's row.
        // (Falls back to every set only in the sliver where the window's DATE admits a session its
        // INSTANT does not -- a point is still plotted there, so it still needs a kind.)
        List<WorkoutSet> visible = visibleTo(access.accountId(), all);
        SessionVolume.Kind volumeKind = all.isEmpty() ? null
                : sessionVolume.kindOf(all.get(0).getExercise().isDurationTracked(), visible.isEmpty() ? all : visible);

        // Seed the running best from everything before the window so a PR from outside the
        // requested range isn't wrongly re-flagged as new once it scrolls into view.
        // A bodyweight day is held to the most reps at bodyweight, and any other to the best before it. The
        // first bodyweight day after weighted ones is a starting mark (statsFromHistory.js#exerciseTrend).
        BigDecimal runningBestLb = BigDecimal.ZERO;
        int runningReps = 0;
        WorkoutSet leastHelp = null;
        Map<Long, List<WorkoutSet>> sessionsInWindow = new LinkedHashMap<>();
        for (WorkoutSet s : all) {
            LocalDate date = LocalDate.ofInstant(s.getSession().getStartedAt(), zoneId);
            if (date.isBefore(rangeStart)) {
                if (!SetMeasures.ranksOnValue(s)) {
                    continue;
                }
                if (s.isAssisted()) {
                    leastHelp = leastHelp == null || setMeasures.outranks(s, leastHelp) ? s : leastHelp;
                } else if (SetMeasures.isBodyweightReps(s)) {
                    runningReps = Math.max(runningReps, s.getReps());
                } else {
                    runningBestLb = runningBestLb.max(setMeasures.comparableValue(s));
                }
            } else {
                sessionsInWindow.computeIfAbsent(s.getSession().getId(), k -> new ArrayList<>()).add(s);
            }
        }

        List<Map.Entry<Long, List<WorkoutSet>>> orderedSessions = sessionsInWindow.entrySet().stream()
                .sorted(Comparator.comparing(e -> e.getValue().get(0).getSession().getStartedAt()))
                .toList();

        List<ExerciseTrendPointDto> points = new ArrayList<>();
        for (Map.Entry<Long, List<WorkoutSet>> entry : orderedSessions) {
            List<WorkoutSet> sessionSets = entry.getValue();
            // A workout of nothing but Countdown holds has no best to plot (phase 5).
            WorkoutSet best = bestSet(sessionSets).orElse(null);
            if (best == null) {
                continue;
            }
            BigDecimal weightLb = setMeasures.weightLb(best);
            BigDecimal est1rmLb = best.isAssisted() ? null : setMeasures.comparableValue(best);
            boolean isPr;
            if (best.isAssisted()) {
                isPr = leastHelp == null || setMeasures.outranks(best, leastHelp);
                leastHelp = isPr ? best : leastHelp;
            } else if (SetMeasures.isBodyweightReps(best)) {
                isPr = best.getReps() > runningReps && (runningReps > 0 || runningBestLb.signum() == 0);
            } else {
                isPr = est1rmLb.compareTo(runningBestLb) > 0;
                runningBestLb = runningBestLb.max(est1rmLb);
            }
            runningReps = Math.max(runningReps, mostBodyweightReps(sessionSets));

            // The other four ways to read the same session, so the client's metric switcher plots
            // all of them from this one response. Note heaviestWeight is genuinely a different set
            // from `best` much of the time -- 225x1 tops the bar but loses to 185x8 on est. 1RM.
            BigDecimal heaviestWeightLb = null;
            int heaviestWeightReps = 0;
            BigDecimal bestSetVolumeLb = BigDecimal.ZERO;
            BigDecimal sessionVolumeTotal = sessionVolume.sessionVolume(sessionSets, volumeKind);
            int totalReps = 0;
            Integer bestHoldSeconds = null;
            int totalHoldSeconds = 0;
            for (WorkoutSet s : sessionSets) {
                if (s.getDurationSeconds() != null) {
                    totalHoldSeconds += s.getDurationSeconds();
                    if (bestHoldSeconds == null || s.getDurationSeconds() > bestHoldSeconds) {
                        bestHoldSeconds = s.getDurationSeconds();
                    }
                }
                BigDecimal setWeightLb = s.isAssisted() ? BigDecimal.ZERO : setMeasures.weightLb(s);
                // Ties broken by reps so an all-bodyweight session reports its best rep set rather
                // than whichever 0-weight set happened to come first.
                int weightComparison = heaviestWeightLb == null ? 1 : setWeightLb.compareTo(heaviestWeightLb);
                if (weightComparison > 0 || (weightComparison == 0 && s.getReps() > heaviestWeightReps)) {
                    heaviestWeightLb = setWeightLb;
                    heaviestWeightReps = s.getReps();
                }
                BigDecimal setVolumeLb = sessionVolume.loadVolumeLb(s);
                if (setVolumeLb.compareTo(bestSetVolumeLb) > 0) {
                    bestSetVolumeLb = setVolumeLb;
                }
                totalReps += s.getReps();
            }

            LocalDate date = LocalDate.ofInstant(best.getSession().getStartedAt(), zoneId);
            points.add(new ExerciseTrendPointDto(date, best.getSession().getId(),
                    weightLb.setScale(1, RoundingMode.HALF_UP), best.getReps(),
                    scaled(est1rmLb), isPr,
                    heaviestWeightLb.setScale(1, RoundingMode.HALF_UP), heaviestWeightReps,
                    bestSetVolumeLb.setScale(1, RoundingMode.HALF_UP),
                    sessionVolumeTotal.setScale(1, RoundingMode.HALF_UP), volumeKind.wire(),
                    totalReps, sessionSets.size(),
                    bestHoldSeconds, totalHoldSeconds));
        }
        return points;
    }

    // All-time records for one exercise, deliberately not range-scoped -- see ExerciseRecordsDto.
    // One pass over the same per-exercise query getBest/getExerciseTrend already use; no new
    // repository method and no second full-history load.
    @Transactional(readOnly = true)
    public ExerciseRecordsDto getExerciseRecords(AccountAccess access, Long personId, Long exerciseId, String zone) {
        Person person = personService.requireVisiblePerson(personId, access);
        ZoneId zoneId = resolveZone(zone);
        List<WorkoutSet> all = weighed(visibleTo(access.accountId(),
                workoutSetRepository.loadExerciseChronologically(person.getId(), exerciseId)));
        if (all.isEmpty()) {
            return new ExerciseRecordsDto(null, null, null, null, null, null, null, 0, 0, 0,
                    BigDecimal.ZERO.setScale(1, RoundingMode.HALF_UP), false, false, null, null);
        }

        WorkoutSet heaviest = null;
        WorkoutSet bestEst1rm = null;
        BigDecimal bestEst1rmLb = null;
        WorkoutSet bestSetVolume = null;
        WorkoutSet mostReps = null;
        WorkoutSet longestHold = null;
        WorkoutSet heaviestLoadHeld = null;
        int totalReps = 0;
        int totalHoldSeconds = 0;
        BigDecimal totalVolumeLb = BigDecimal.ZERO;
        boolean bodyweightOnly = true;
        // Every set of one exercise shares that exercise's measure, so this is a property of the
        // exercise read off the data rather than a per-set mix.
        boolean durationTracked = all.get(0).getExercise().isDurationTracked();
        boolean assisted = all.get(0).isAssisted();
        SessionVolume.Kind volumeKind = sessionVolume.kindOf(durationTracked, all);
        Map<Long, BigDecimal> volumeBySession = new LinkedHashMap<>();
        Map<Long, WorkoutSet> anySetInSession = new LinkedHashMap<>();

        for (WorkoutSet s : all) {
            BigDecimal weightLb = setMeasures.weightLb(s);
            BigDecimal setVolumeLb = sessionVolume.loadVolumeLb(s);

            // Heaviest weight, more reps as the tiebreak.
            if (heaviest == null || isBetter(weightLb, reps(s), setMeasures.weightLb(heaviest), reps(heaviest))) {
                heaviest = s;
            }
            // Deliberately NOT the same thing as `heaviest`: Epley rewards reps, so 185x8 (~234)
            // outranks a 225x1 single. Bodyweight sets are skipped rather than run through
            // comparableLb -- a rep count competing against pounds would win on any set past ~1
            // rep for a lightly-loaded lift. Ties go to the heavier actual load, since Epley
            // extrapolates further (and less reliably) the more reps you feed it.
            if (isLoaded(s)) {
                // At weight != 0 this IS the Epley estimate in pounds (SetMeasures#comparableLb).
                BigDecimal est1rmLb = setMeasures.comparableLb(s.getWeight(), s.getReps(), s.getUnit());
                if (bestEst1rm == null || isBetter(est1rmLb, weightLb, bestEst1rmLb, setMeasures.weightLb(bestEst1rm))) {
                    bestEst1rm = s;
                    bestEst1rmLb = est1rmLb;
                }
            }
            if (bestSetVolume == null || isBetter(setVolumeLb, weightLb, setVolumeLb(bestSetVolume),
                    setMeasures.weightLb(bestSetVolume))) {
                bestSetVolume = s;
            }
            // The mirror of `heaviest`: most reps, heavier weight as the tiebreak, or less help.
            if (mostReps == null || isBetter(reps(s), s.isAssisted() ? weightLb.negate() : weightLb,
                    reps(mostReps), s.isAssisted() ? setMeasures.weightLb(mostReps).negate() : setMeasures.weightLb(mostReps))) {
                mostReps = s;
            }

            // The two records that carry the signal for a hold. Longest hold ranks on seconds
            // alone; heaviest load held is the separate record that keeps added load visible
            // without inventing a load-adjusted score for it -- see comparableValue.
            if (s.getDurationSeconds() != null) {
                totalHoldSeconds += s.getDurationSeconds();
                // A Countdown's time was the clock's, so it is never Longest time (phase 5); its
                // load still counts toward Heaviest load held.
                if (SetMeasures.ranksOnValue(s) && (longestHold == null || isBetter(BigDecimal.valueOf(s.getDurationSeconds()), weightLb,
                        BigDecimal.valueOf(longestHold.getDurationSeconds()), setMeasures.weightLb(longestHold)))) {
                    longestHold = s;
                }
                if (heaviestLoadHeld == null || isBetter(weightLb, BigDecimal.valueOf(s.getDurationSeconds()),
                        setMeasures.weightLb(heaviestLoadHeld), BigDecimal.valueOf(heaviestLoadHeld.getDurationSeconds()))) {
                    heaviestLoadHeld = s;
                }
            }

            totalReps += s.getReps();
            totalVolumeLb = totalVolumeLb.add(setVolumeLb);
            if (isLoaded(s)) {
                bodyweightOnly = false;
            }
            volumeBySession.merge(s.getSession().getId(), sessionVolume.setVolume(s, volumeKind), BigDecimal::add);
            anySetInSession.putIfAbsent(s.getSession().getId(), s);
        }

        Map.Entry<Long, BigDecimal> bestSession = volumeBySession.entrySet().stream()
                .max(Map.Entry.comparingByValue())
                .orElseThrow();

        // A hold has no meaningful est. 1RM and no meaningful rep record -- a column of zeros is
        // worse than no column, the same call bodyweightOnly already makes for weight-based rows.
        return new ExerciseRecordsDto(
                bestEst1rm == null || durationTracked ? null : toRecordEntry(bestEst1rmLb, bestEst1rm, zoneId),
                assisted ? null : toRecordEntry(setMeasures.weightLb(heaviest), heaviest, zoneId),
                toRecordEntry(setVolumeLb(bestSetVolume), bestSetVolume, zoneId),
                new RecordEntryDto(bestSession.getValue().setScale(1, RoundingMode.HALF_UP), null, null, null,
                        sessionDate(anySetInSession.get(bestSession.getKey()), zoneId)),
                durationTracked ? null : toRecordEntry(BigDecimal.valueOf(mostReps.getReps()), mostReps, zoneId),
                longestHold == null ? null
                        : toRecordEntry(BigDecimal.valueOf(longestHold.getDurationSeconds()), longestHold, zoneId),
                heaviestLoadHeld == null ? null
                        : toRecordEntry(setMeasures.weightLb(heaviestLoadHeld), heaviestLoadHeld, zoneId),
                all.size(),
                totalReps,
                totalHoldSeconds,
                totalVolumeLb.setScale(1, RoundingMode.HALF_UP),
                bodyweightOnly,
                durationTracked,
                volumeKind.wire(),
                assisted ? bestSet(all).map(s -> toRecordEntry(setMeasures.weightLb(s), s, zoneId)).orElse(null) : null);
    }

    // Weight a person lifted: neither bodyweight's 0 nor an assisted machine's help.
    private static boolean isLoaded(WorkoutSet set) {
        return !set.isAssisted() && set.getWeight().signum() != 0;
    }

    // "Is (value, tiebreak) a better record than the incumbent?" -- strictly greater on value, or
    // equal on value and strictly greater on the tiebreak. Both sides stay BigDecimal so a weight
    // used as a tiebreak keeps its fraction (22.5 vs 22.7 must not both truncate to 22).
    private boolean isBetter(BigDecimal value, BigDecimal tiebreak, BigDecimal bestValue, BigDecimal bestTiebreak) {
        int comparison = value.compareTo(bestValue);
        return comparison > 0 || (comparison == 0 && tiebreak.compareTo(bestTiebreak) > 0);
    }

    private BigDecimal reps(WorkoutSet set) {
        return BigDecimal.valueOf(set.getReps());
    }

    private BigDecimal secondsHeld(WorkoutSet set) {
        return set.getDurationSeconds() == null ? BigDecimal.ZERO : BigDecimal.valueOf(set.getDurationSeconds());
    }

    private BigDecimal setVolumeLb(WorkoutSet set) {
        return sessionVolume.loadVolumeLb(set);
    }

    private static BigDecimal scaled(BigDecimal value) {
        return value == null ? null : value.setScale(1, RoundingMode.HALF_UP);
    }

    private LocalDate sessionDate(WorkoutSet set, ZoneId zoneId) {
        return LocalDate.ofInstant(set.getSession().getStartedAt(), zoneId);
    }

    private RecordEntryDto toRecordEntry(BigDecimal valueLb, WorkoutSet set, ZoneId zoneId) {
        return new RecordEntryDto(valueLb.setScale(1, RoundingMode.HALF_UP),
                setMeasures.weightLb(set).setScale(1, RoundingMode.HALF_UP), set.getReps(), set.getDurationSeconds(),
                sessionDate(set, zoneId));
    }
}
