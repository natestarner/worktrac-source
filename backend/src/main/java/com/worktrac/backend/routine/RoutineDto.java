package com.worktrac.backend.routine;

import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.tag.Tag;

import java.time.Instant;
import java.util.List;

/**
 * A routine, and — when somebody else put it there — who.
 *
 * <p>{@code assignedByName} is a NAME and nothing more, exactly like {@code MembershipDto.ownerName}
 * and {@code ExerciseDto.createdByName}. It answers "where did this come from?" on the client's own
 * Routines list, which is what makes a program feel assigned rather than mysteriously present.
 *
 * <p>⚠️ <b>A null {@code assignedByName} is legitimate and must render as naming nobody.</b> Three ways it happens: the
 * routine was built by the person themselves (the overwhelming majority), the assigning login has
 * since been removed ({@code ON DELETE SET NULL} — a client keeps the program they are following),
 * or the assigner has no person in this account to take a name from. Never print "null", and never
 * infer "self-made" from a null name alone — check {@code assignedAt}.
 *
 * <p>{@code family}, {@code managedByName} and {@code editable} (phase 2a): a family routine shows on
 * everyone's list; {@code managedByName} names whoever made it ("Nate manages this routine"), null
 * when nobody is recorded (render it as naming nobody, never "null"); {@code editable} is false when
 * this login may change only its own targets on it. The client hides what the server would refuse.
 *
 * <p>{@code timesDone}, {@code lastDoneAt} and {@code lastRunKey} (phase 1d) are the person's runs
 * of it that have at least one set: 0 / null / null for a routine never done. {@code lastRunKey}
 * lets the device tell whether the run it just finished is already counted (Routine complete's
 * "6th time"). Only {@code RoutineService.list} fills them, in one statement; a single routine
 * returned from a write carries zeroes, which the client never reads as a count (it refetches the
 * list after every write).
 *
 * <p>{@code lastTogether} (phase 2b) is who did the person's latest run of it together, them included:
 * the people "Who's doing this?" ticks the next time they start it. Empty when that run was started
 * alone, never done, or where household members don't see each other. Person ids only; the client
 * already holds the names.
 *
 * <p>{@code routineType} (phase 3) is "standard" or "timed": a timed routine's steps carry their
 * settings and its page shows everyone's own targets. Absent (a cache from before phase 3) reads as
 * standard.
 *
 * <p>{@code rounds}, {@code roundRestSeconds} and {@code roundRestUntilReady} (V147): how many times the
 * workout steps play and the rest between rounds. Absent (an older cache) reads as 1 round.
 *
 * <p>{@code canShare} and {@code shareCode} (Duet loop 2): whether this login may share it by link, and
 * the live code when it is shared (null for everyone else). {@code sourceName} is the label a copy made
 * with Add carries ("Pat S.", "Huddle"), null on every other routine.
 *
 * <p>{@code sourceShareCode} (Duet loop 3, S5): on a copy made with Add, the live link code of the
 * routine it came from, so a shared page and Explore can say "In your routines" whatever the copy is
 * now called. The code is all that goes out: never the other household's routine id. Null when that
 * routine is no longer shared, or this isn't such a copy.
 *
 * <p>{@code updateAvailable}: on such a copy, that routine has changed since and this login may change the
 * copy: the card's "Pat S. updated this routine" (RoutineUpdateService). Only the list fills it, like
 * {@code timesDone}. Absent (an older cache) reads as false.
 *
 * <p>{@code tags} are the names of the household's tags on it; the app has the one order tags are listed
 * in. {@code suggestedTagOff}: Huddle's suggested workout type was taken off. The suggestion itself is the
 * app's to work out, so it is not here. Both absent (an older cache) read as none.
 *
 * <p>{@code circuits} (V206): the Workout's circuits in order, each step naming its own by id
 * ({@code RoutineExerciseDto.circuitId}). Empty, or absent in an older cache, is one group repeated
 * {@code rounds} times. When it isn't empty the circuits say it all, and {@code rounds} and its rest are only
 * what an app from before circuits plays.
 *
 * <p>{@code cover} (V234): the photo at the top of its page, a creator's own or the one a copy came with, or null.
 * {@code canAddCover}: this login is a creator and may put one on it.
 *
 * <p>{@code programId} (V217): the program this routine lives inside, or null for one on the Routines list.
 * {@code listedRoutineId}: on a program's own copy, the routine on the Routines list it was made from.
 * {@code editedInProgram}: such a copy has been changed since, in the program (not its original, on the list).
 */
public record RoutineDto(Long id, String name, List<RoutineExerciseDto> exercises,
                         String assignedByName, Instant assignedAt,
                         int timesDone, Instant lastDoneAt, String lastRunKey,
                         boolean family, String managedByName, boolean managedByYou, boolean editable,
                         List<Long> lastTogether,
                         String routineType, int rounds, Integer roundRestSeconds, boolean roundRestUntilReady,
                         boolean canShare, String shareCode, String sourceName,
                         String sourceShareCode, boolean updateAvailable,
                         List<String> tags, boolean suggestedTagOff, List<CircuitDto> circuits, Long programId,
                         CoverDto cover, boolean canAddCover, Long listedRoutineId, boolean editedInProgram) {

    /**
     * @param steps          the steps, each carrying this person's targets ({@code RoutineExerciseDto.from})
     * @param editable       whether this login may change the routine itself (name, steps, Family,
     *                       delete): the server's own answer, like {@code ExerciseDto.renamable}
     * @param managedByName  on a family routine, the name of whoever made it, or null
     * @param managedByYou   on a family routine, whether this login made it: the card's "Managed by"
     *                       line shows only when someone ELSE manages it (routines list hand-off).
     *                       Compared by login id, never by name, which two people can share
     * @param seeEachOther   whether household members see each other; when not, nobody is named together
     * @param canShare       whether this login may share it by link (RoutineShareService#mayShare). The
     *                       share code goes only to that login: nobody else on a family routine sees it
     */
    public static RoutineDto from(Routine routine, List<RoutineExerciseDto> steps, String assignedByName,
                                  RoutineRunService.Tally tally, boolean editable, String managedByName,
                                  boolean managedByYou, boolean seeEachOther, boolean canShare,
                                  String sourceShareCode, boolean updateAvailable, CoverDto cover, boolean canAddCover) {
        return new RoutineDto(
                routine.getId(),
                routine.getName(),
                steps,
                assignedByName,
                routine.getAssignedAt(),
                tally == null ? 0 : tally.timesDone(),
                tally == null ? null : tally.lastDoneAt(),
                tally == null ? null : tally.lastRunKey(),
                routine.isFamily(),
                routine.isFamily() ? managedByName : null,
                routine.isFamily() && managedByYou,
                editable,
                tally == null || !seeEachOther ? List.of() : List.copyOf(tally.lastTogether()),
                routine.getRoutineType(),
                routine.getRounds(),
                routine.getRoundRestSeconds(),
                routine.isRoundRestUntilReady(),
                canShare,
                canShare ? routine.getShareCode() : null,
                routine.getSourceName(),
                sourceShareCode,
                updateAvailable,
                routine.getTags().stream().map(Tag::getName).sorted().toList(),
                routine.isSuggestedTagOff(),
                RoutineCircuits.of(routine).toDtos(),
                routine.getProgramId(),
                cover,
                canAddCover,
                routine.isProgramsCopy() ? routine.getSourceRoutineId() : null,
                routine.isProgramsCopy() && routine.isEditedSinceCopy());
    }
}
