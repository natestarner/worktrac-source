package com.worktrac.backend.exercise;

import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.ServiceUnavailableException;
import com.worktrac.backend.common.TooManyRequestsException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.ratelimit.VideoLookupRateLimiter;
import com.worktrac.backend.routine.RoutineVersions;
import java.time.Clock;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A how-to video on a household's own exercise: a YouTube link, looked up so it can be played before it is saved, and
 * asked about again when it is. What is kept is the video's id, its start, its channel's name and its shape
 * ({@link YouTubeLinks}); nothing is uploaded or copied.
 *
 * <p>Who may: whoever may change every exercise in the household ({@link Permission#EDIT_ANY_SHARED_RESOURCE}: the
 * account holder, a trusted member, a trainer, an assistant), because everyone who has the exercise sees it. A member
 * who added the exercise may still change its picture. A library exercise's video is Huddle's.
 */
@Service
public class OwnExerciseVideos {

    static final String NOT_A_LINK = "That isn't a YouTube video link.";
    static final String CANNOT_PLAY = "Huddle can't play this video. On YouTube, make it Public or Unlisted and allow embedding, "
            + "then try again.";
    static final String TURNED_OFF = "This video can't be used in Huddle.";
    static final String NO_ANSWER = "Couldn't reach YouTube. Try again.";

    // The column's (V94).
    private static final int LONGEST_LABEL = 100;

    private final ExerciseService exerciseService;
    private final ExerciseVisibility visibility;
    private final ExerciseVideoRepository videos;
    private final TurnedOffVideoRepository turnedOff;
    private final ExerciseSourceRepository sources;
    private final VideoAvailabilityProbe probe;
    private final VideoLookupRateLimiter rateLimiter;
    private final RoutineVersions routineVersions;
    private final Clock clock;
    private final TransactionTemplate transaction;

    public OwnExerciseVideos(ExerciseService exerciseService, ExerciseVisibility visibility,
                             ExerciseVideoRepository videos, TurnedOffVideoRepository turnedOff,
                             ExerciseSourceRepository sources, VideoAvailabilityProbe probe,
                             VideoLookupRateLimiter rateLimiter, RoutineVersions routineVersions, Clock clock,
                             PlatformTransactionManager transactionManager) {
        this.exerciseService = exerciseService;
        this.visibility = visibility;
        this.videos = videos;
        this.turnedOff = turnedOff;
        this.sources = sources;
        this.probe = probe;
        this.rateLimiter = rateLimiter;
        this.routineVersions = routineVersions;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    /** What a pasted link would show, for the person to play before they save it. */
    public ExerciseVideoDto lookUp(AccountAccess access, String link) {
        YouTubeLinks.Video found = YouTubeLinks.parse(link).orElseThrow(() -> new IllegalArgumentException(NOT_A_LINK));
        if (turnedOff.isTurnedOff(found.videoId())) {
            throw new IllegalArgumentException(TURNED_OFF);
        }
        if (!rateLimiter.tryLookUp(access.userId())) {
            throw new TooManyRequestsException("That's a lot of videos at once. Try again in a little while.");
        }
        VideoAvailabilityProbe.Details details = probe.lookUp(found.videoId());
        return switch (details.availability()) {
            case AVAILABLE -> new ExerciseVideoDto("youtube", found.videoId(), found.startSeconds(),
                    label(details.channel()), details.tall(), false);
            case UNAVAILABLE -> throw new IllegalArgumentException(CANNOT_PLAY);
            case UNKNOWN -> throw new ServiceUnavailableException(NO_ANSWER);
        };
    }

    /** Puts the video on one of the household's own exercises, or with no link takes it off. */
    // Not @Transactional: YouTube is asked between two transactions, so a slow answer never holds a database connection.
    public ExerciseDto save(AccountAccess access, Long exerciseId, String link) {
        transaction.executeWithoutResult(status -> requireOwn(access, exerciseId));
        ExerciseVideoDto video = link == null ? null : lookUp(access, link);
        return transaction.execute(status -> {
            Exercise exercise = requireOwn(access, exerciseId);
            ExerciseVideo before = videos.forExercise(exerciseId);
            if (video == null) {
                videos.remove(exerciseId);
            } else {
                videos.save(exerciseId, video, clock.instant());
            }
            ExerciseVideo after = videos.forExercise(exerciseId);
            if (!(before == null ? after == null : before.sameAs(after))) {
                sources.videoFromShare(exerciseId, false);
                sources.nowTheirs(exerciseId);
                routineVersions.exerciseChanged(exerciseId);
            }
            return exerciseService.toDto(access, exercise);
        });
    }

    private Exercise requireOwn(AccountAccess access, Long exerciseId) {
        Exercise exercise = visibility.requireUsable(access, access.selfPersonId(), exerciseId);
        if (exercise.isGlobal()) {
            throw new ForbiddenException("The video of a preloaded exercise can't be changed");
        }
        // The handler's annotation says it too. Here because who may change a video is this feature's rule, and
        // HandlerPermissionCoverageTest checks only that there is an annotation, not which.
        if (!access.has(Permission.EDIT_ANY_SHARED_RESOURCE)) {
            throw new ForbiddenException("Only whoever manages this household's exercises can change a how-to video");
        }
        return exercise;
    }

    private static String label(String channel) {
        String name = Objects.requireNonNullElse(channel, "").replaceAll("\\p{Cntrl}", " ").trim();
        if (name.isEmpty()) {
            return "YouTube";
        }
        return name.length() <= LONGEST_LABEL ? name : name.substring(0, LONGEST_LABEL).trim();
    }
}
