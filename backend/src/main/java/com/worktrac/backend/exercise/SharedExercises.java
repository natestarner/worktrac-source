package com.worktrac.backend.exercise;

import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.routine.RoutineVersions;
import java.time.Clock;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;
import org.springframework.stereotype.Component;

/**
 * The exercises of a shared routine or program, as the person adding it has them: which of their own each one is, made
 * when there is none, and kept up with its creator's while they leave it alone ({@link ExerciseComparison}, V229).
 *
 * <p>What travels: the name, the measure, the type, the muscles, the picture and the how-to video. Never the creator's
 * notes, setup fields or tags. Called inside the routine's own transaction, after its guards have run.
 */
@Component
public class SharedExercises {

    private final ExerciseService exerciseService;
    private final ExerciseRepository exerciseRepository;
    private final ExerciseSourceRepository sources;
    private final ExerciseVideoRepository videos;
    private final ExerciseImageRepository images;
    private final ExerciseMuscleResolver muscleResolver;
    private final ExerciseMuscleWriter muscleWriter;
    private final ExerciseVisibility visibility;
    private final RoutineVersions routineVersions;
    private final Clock clock;

    public SharedExercises(ExerciseService exerciseService, ExerciseRepository exerciseRepository,
                           ExerciseSourceRepository sources, ExerciseVideoRepository videos,
                           ExerciseImageRepository images, ExerciseMuscleResolver muscleResolver,
                           ExerciseMuscleWriter muscleWriter, ExerciseVisibility visibility,
                           RoutineVersions routineVersions, Clock clock) {
        this.exerciseService = exerciseService;
        this.exerciseRepository = exerciseRepository;
        this.sources = sources;
        this.videos = videos;
        this.images = images;
        this.muscleResolver = muscleResolver;
        this.muscleWriter = muscleWriter;
        this.visibility = visibility;
        this.routineVersions = routineVersions;
        this.clock = clock;
    }

    /**
     * The exercise this login uses for a shared one: a library exercise as it is, the one of theirs that came from it,
     * the one of theirs with its name and measure, or a new one. One they have already catches up with its creator's.
     */
    public Exercise forAdder(AccountAccess access, Exercise theirs) {
        if (theirs.isGlobal() && !theirs.isDeleted()) {
            return theirs;
        }
        Exercise mine = already(access, theirs);
        if (mine == null) {
            return make(access, theirs);
        }
        if (!mine.isGlobal() && !mine.getId().equals(theirs.getId()) && !theirs.isGlobal()) {
            ExerciseComparison comparison = compare(access, List.of(mine), List.of(theirs));
            if (!comparison.isLinked(mine)) {
                sources.add(mine.getId(), theirs.getId(), ExerciseSourceRepository.FILLS);
            }
            take(comparison, mine, theirs);
        }
        return mine;
    }

    // By where it came from first, so an exercise its creator has renamed since is still one exercise here.
    private Exercise already(AccountAccess access, Exercise theirs) {
        List<Long> copies = theirs.isGlobal() ? List.of() : sources.copiesIn(access.accountId(), theirs.getId());
        if (!copies.isEmpty()) {
            Exercise copy = visibility.usableAmong(access, access.selfPersonId(), copies).stream()
                    .min(Comparator.comparing(Exercise::getId)).orElse(null);
            if (copy != null) {
                return copy;
            }
        }
        return exerciseService.sameNamed(access, theirs.getName().trim(), theirs.getTrackingType());
    }

    private Exercise make(AccountAccess access, Exercise theirs) {
        ExerciseMuscles muscles = muscleResolver.forExercise(theirs);
        ExerciseDto made = exerciseService.add(access, new ExerciseRequest(theirs.getName(), null, theirs.getTrackingType(),
                muscles.primary(), muscles.secondary(), theirs.getLoadType(), images.forExercise(theirs.getId())));
        Exercise mine = exerciseRepository.getReferenceById(made.id());
        if (!theirs.isGlobal()) {
            sources.add(mine.getId(), theirs.getId(), ExerciseSourceRepository.FOLLOWS);
            takeVideo(mine, videos.forExercise(theirs.getId()));
        }
        return mine;
    }

    /** Both sides' pictures, videos and muscles, in a handful of queries however many exercises there are. */
    public ExerciseComparison compare(AccountAccess access, Collection<Exercise> mine, Collection<Exercise> theirs) {
        List<Long> own = mine.stream().filter(exercise -> !exercise.isGlobal()).map(Exercise::getId).distinct().toList();
        List<Long> shared = theirs.stream().filter(exercise -> !exercise.isGlobal()).map(Exercise::getId).distinct().toList();
        if (own.isEmpty() || shared.isEmpty()) {
            return ExerciseComparison.BY_NAME;
        }
        List<Long> both = Stream.concat(own.stream(), shared.stream()).distinct().toList();
        return new ExerciseComparison(access, sources.forExercises(own), videos.forExercises(both),
                images.forExercises(both), muscleResolver.forExercises(both));
    }

    /** Gives {@code mine} what the comparison says an update changes in it. */
    public void take(ExerciseComparison comparison, Exercise mine, Exercise theirs) {
        List<ExerciseComparison.Change> changes = comparison.changes(mine, theirs);
        if (changes.isEmpty()) {
            return;
        }
        // One from before V229 that is given a video has to say where it came from, so it can be reported.
        if (!sources.forExercises(List.of(mine.getId())).containsKey(mine.getId())) {
            sources.add(mine.getId(), theirs.getId(), ExerciseSourceRepository.FILLS);
        }
        for (ExerciseComparison.Change change : changes) {
            switch (change.part()) {
                case ExerciseComparison.VIDEO -> takeVideo(mine, comparison.videoOf(theirs));
                case ExerciseComparison.PICTURE -> {
                    String picture = comparison.pictureOf(theirs);
                    if (picture == null) {
                        images.remove(mine.getId());
                    } else {
                        images.save(mine.getId(), picture);
                    }
                }
                case ExerciseComparison.MUSCLES -> {
                    ExerciseMuscles muscles = comparison.musclesOf(theirs);
                    muscleWriter.replace(mine.getId(), muscles.primary(), muscles.secondary());
                }
                case ExerciseComparison.LOAD_TYPE -> mine.setLoadType(theirs.getLoadType());
                default -> throw new IllegalStateException("Unknown part: " + change.part());
            }
        }
        // Somebody may have added this person's routine in turn.
        routineVersions.exerciseChanged(mine.getId());
    }

    private void takeVideo(Exercise mine, ExerciseVideo theirs) {
        if (theirs == null) {
            videos.remove(mine.getId());
            sources.videoFromShare(mine.getId(), false);
        } else if (theirs.playable()) {
            videos.save(mine.getId(), theirs.video(), clock.instant());
            sources.videoFromShare(mine.getId(), true);
        }
    }
}
