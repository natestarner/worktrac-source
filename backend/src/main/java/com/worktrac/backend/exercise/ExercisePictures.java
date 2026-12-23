package com.worktrac.backend.exercise;

import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.regex.Pattern;

/**
 * The pictures a household may give one of its OWN exercises: any drawing the library has, or one of
 * the app's simple icons. Only keys are stored; the client draws them.
 *
 * <p>The icons have no file and no library row, so they are listed here. The client's list
 * ({@code utils/exerciseIcons.js}) must be the same: both are checked against
 * {@code shared/exercise-pictures/icons.json}. An app too old to know a key shows its dumbbell.
 */
@Component
public class ExercisePictures {

    private static final Set<String> ICON_KEYS = Set.of("icon-initials", "icon-dumbbell", "icon-barbell",
            "icon-kettlebell", "icon-machine", "icon-bodyweight", "icon-cardio", "icon-timer");

    // The column's CHECK, applied first: SQL Server's = ignores trailing spaces, so "air-squat " would
    // read as known and then fail the CHECK -- a 500 the outbox retries forever.
    private static final Pattern KEY = Pattern.compile("[a-z0-9-]{1,100}");

    private final ExerciseImageRepository repository;

    public ExercisePictures(ExerciseImageRepository repository) {
        this.repository = repository;
    }

    public static Set<String> iconKeys() {
        return ICON_KEYS;
    }

    /** Whether {@code key} is a picture that can be chosen. */
    boolean isKnown(String key) {
        return key != null && KEY.matcher(key).matches()
                && (ICON_KEYS.contains(key) || repository.isLibraryKey(key));
    }

    /**
     * The picture a CREATE asked for. ⚠️ An unknown key is ignored, never refused: the create is a
     * durable offline write, and a 400 would discard it with every set queued behind its temp id.
     */
    void saveIfKnown(Long exerciseId, String key) {
        if (isKnown(key)) {
            repository.save(exerciseId, key);
        }
    }

    /** Changes the picture later: null takes it off, and an unknown key is refused. */
    void replace(Long exerciseId, String key) {
        if (key == null) {
            repository.remove(exerciseId);
        } else if (isKnown(key)) {
            repository.save(exerciseId, key);
        } else {
            throw new IllegalArgumentException("That picture isn't available. Choose another one.");
        }
    }
}
