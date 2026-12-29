package com.worktrac.backend.exercise;

import com.worktrac.backend.membership.AccountAccess;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * A person's exercises against the shared ones they came from: which is which, and what taking the creator's changes
 * would do to each. Pure, so what an update says and what it does come from one answer, as a routine's steps do
 * ({@code RoutineChanges}).
 *
 * <p>The rules, which are {@code link}'s in V229: an exercise Add made takes whatever its creator changes, one the
 * person had already only gets a picture or a video it lacks, and one they changed themselves is left alone. A name
 * never follows. A video that can't be played now is no change either way: it may be back tomorrow.
 */
public final class ExerciseComparison {

    public static final String VIDEO = "video";
    public static final String PICTURE = "picture";
    public static final String MUSCLES = "muscles";
    public static final String LOAD_TYPE = "loadType";

    /** One thing an update would change. {@code from} and {@code to} are null for none. */
    public record Change(String part, String from, String to) {
    }

    /** Nothing is known about any exercise but its name: the comparison before there were any. */
    static final ExerciseComparison BY_NAME = new ExerciseComparison(null, Map.of(), Map.of(), Map.of(), Map.of());

    private final AccountAccess access;
    private final Map<Long, ExerciseSourceRepository.Source> sources;
    private final Map<Long, ExerciseVideo> videos;
    private final Map<Long, String> pictures;
    private final Map<Long, ExerciseMuscles> muscles;

    ExerciseComparison(AccountAccess access, Map<Long, ExerciseSourceRepository.Source> sources,
                       Map<Long, ExerciseVideo> videos, Map<Long, String> pictures, Map<Long, ExerciseMuscles> muscles) {
        this.access = access;
        this.sources = sources;
        this.videos = videos;
        this.pictures = pictures;
        this.muscles = muscles;
    }

    /** Whether the person's exercise is the one they use for the shared one, whatever either has been renamed since. */
    public boolean same(Exercise mine, Exercise theirs) {
        ExerciseSourceRepository.Source source = sources.get(mine.getId());
        return Objects.equals(mine.getId(), theirs.getId())
                || source != null && source.exerciseId().equals(theirs.getId())
                || mine.getName().trim().equalsIgnoreCase(theirs.getName().trim())
                        && Objects.equals(mine.getTrackingType(), theirs.getTrackingType());
    }

    /** What an update would change in {@code mine}, which is the one they use for {@code theirs}. */
    public List<Change> changes(Exercise mine, Exercise theirs) {
        List<Change> out = new ArrayList<>();
        // A library exercise is Huddle's, and one of somebody else's in the household isn't this login's to change.
        if (access == null || mine.isGlobal() || theirs.isGlobal() || mine.getId().equals(theirs.getId())
                || !access.mayEditSharedResource(mine.getCreatedByUserId())) {
            return out;
        }
        String link = linkBetween(mine, theirs);
        if (link.equals(ExerciseSourceRepository.OWN)) {
            return out;
        }
        boolean follows = link.equals(ExerciseSourceRepository.FOLLOWS);
        ExerciseVideo video = videos.get(mine.getId());
        ExerciseVideo theirVideo = videos.get(theirs.getId());
        if (theirVideo == null ? follows && video != null
                : theirVideo.playable() && (video == null || follows && !theirVideo.sameAs(video))) {
            out.add(new Change(VIDEO, label(video), label(theirVideo)));
        }
        String picture = pictures.get(mine.getId());
        String theirPicture = pictures.get(theirs.getId());
        if (!Objects.equals(picture, theirPicture) && (follows || picture == null)) {
            out.add(new Change(PICTURE, picture, theirPicture));
        }
        if (follows) {
            String now = codes(mine);
            String then = codes(theirs);
            if (!now.equals(then)) {
                out.add(new Change(MUSCLES, now, then));
            }
            if (!mine.getLoadType().equals(theirs.getLoadType())) {
                out.add(new Change(LOAD_TYPE, mine.getLoadType(), theirs.getLoadType()));
            }
        }
        return out;
    }

    /** The video an update gives {@code mine}: the creator's, or null when they have taken theirs off. */
    ExerciseVideo videoOf(Exercise theirs) {
        return videos.get(theirs.getId());
    }

    String pictureOf(Exercise theirs) {
        return pictures.get(theirs.getId());
    }

    ExerciseMuscles musclesOf(Exercise exercise) {
        return muscles.getOrDefault(exercise.getId(), ExerciseMuscles.NONE);
    }

    boolean isLinked(Exercise mine) {
        return sources.containsKey(mine.getId());
    }

    // An exercise added before V229 has no row. One that came from somebody else's exercise isn't this one's to change.
    private String linkBetween(Exercise mine, Exercise theirs) {
        ExerciseSourceRepository.Source source = sources.get(mine.getId());
        if (source == null) {
            return ExerciseSourceRepository.FILLS;
        }
        return source.exerciseId().equals(theirs.getId()) ? source.link() : ExerciseSourceRepository.OWN;
    }

    private String codes(Exercise exercise) {
        ExerciseMuscles worked = musclesOf(exercise);
        return String.join(",", worked.primary()) + "/" + String.join(",", worked.secondary());
    }

    private static String label(ExerciseVideo stored) {
        return stored == null ? null : stored.video().sourceLabel();
    }
}
