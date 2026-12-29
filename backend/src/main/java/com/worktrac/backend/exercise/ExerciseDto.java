package com.worktrac.backend.exercise;

import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import java.util.List;

// The catalog/search shape used for exercise search. Tagging/favoriting is per-person (see
// PersonExerciseDto); this is just the searchable pool.
//
// createdByName / createdByYou / renamable are ExerciseAttribution flattened -- who added this row
// and whether the CURRENT login may rename it. Flattened rather than nested so the client reads
// `exercise.renamable` directly, and carried on THIS dto as well as PersonExerciseDto because LogTab
// falls back to the catalog row for an exercise the person has never favorited or logged -- which
// is exactly how a member reaches somebody else's exercise.
//
// primaryMuscles / secondaryMuscles are muscle codes (V91) -- "muscles worked", a fact about the
// movement, not a person's personalization. They live on the catalog row only: the client looks an
// exercise up here by id, so there is one source for them, and the catalog is already cached for
// offline use. Empty lists for an exercise nobody has described; an installed client that predates
// these fields ignores them, and a cached catalog that predates them simply lacks them, so the
// client must treat absent as empty (resilience.md, axis D).
//
// video is the exercise's how-to video (V94), the library's or one the household added, or null: no video, one the
// checker found unavailable, or one Huddle turned off. Never a URL (ExerciseVideoDto).
//
// videoUnavailable: the household's own exercise has a video that can't be played any more, said only to a login that
// may change it (OwnExerciseVideos). Everyone else just sees no video.
//
// loadType is 'external' or 'bodyweight' (V107): whether a weight is expected on a set. A catalog
// cached before it lacks the field, and a newer server may send a value this build doesn't know;
// the client reads both as 'external' (resilience.md, axis D).
//
// aliases are other names a library exercise goes by ("OHP", "Military Press"), for search only
// (V95/V96). Empty for a household's own exercise; absent in a catalog cached before them.
//
// imageKey names the exercise's picture (V110/V111): a library drawing, which the client loads from its
// own bundle as /exercise-images/<key>.webp, or a simple icon it draws itself (ExercisePictures). On a
// household's own exercise it is the picture somebody chose, or null. A key, never a URL, like video. A catalog cached before it lacks the field, and an installed build may not ship a
// newer key's file: the client shows its placeholder for both (resilience.md, axis D).
//
// countsTowardMuscles is false for stretches and cardio (V127): their sets count as conditioning on
// Trends' muscle map rather than toward the muscles listed above. A catalog cached before it lacks
// the field, which the client reads as true, what every exercise was (resilience.md, axis D).
//
// distanceStyle is 'pace', 'speed', 'split' or null (V177): whether a set can carry a distance, and how
// its pace is said. A catalog cached before it lacks the field, which reads as null: a time only, what
// every timed exercise was. A style this build doesn't know reads as null too (resilience.md, axis D).
public record ExerciseDto(
        Long id,
        String name,
        String trackingType,
        boolean isGlobal,
        String createdByName,
        boolean createdByYou,
        boolean renamable,
        List<String> primaryMuscles,
        List<String> secondaryMuscles,
        ExerciseVideoDto video,
        List<String> aliases,
        String loadType,
        String imageKey,
        boolean countsTowardMuscles,
        String distanceStyle,
        boolean videoUnavailable
) {
    static ExerciseDto from(AccountAccess access, Exercise exercise, ExerciseAttribution attribution, ExerciseMuscles muscles,
                            ExerciseVideo video, List<String> aliases, String imageKey) {
        return new ExerciseDto(
                exercise.getId(),
                exercise.getName(),
                exercise.getTrackingType(),
                exercise.isGlobal(),
                attribution.createdByName(),
                attribution.createdByYou(),
                attribution.renamable(),
                muscles.primary(),
                muscles.secondary(),
                ExerciseVideo.shown(video),
                aliases,
                exercise.getLoadType(),
                imageKey,
                exercise.countsTowardMuscles(),
                exercise.getDistanceStyle(),
                video != null && !video.playable() && !exercise.isGlobal()
                        && access.has(Permission.EDIT_ANY_SHARED_RESOURCE));
    }
}
