package com.worktrac.backend.routine;

import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.tag.Tag;
import com.worktrac.backend.tag.TagService;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The one writer of a routine's tags ({@code routine_tags}, V203) and of whether Huddle's suggested workout type
 * was taken off it (V204). Tags are the household's own vocabulary, shared with exercises ({@link TagService}),
 * and belong to the routine: whoever may change it changes them, and everyone who has it sees the same ones.
 *
 * <p>⚠️ <b>A household's own words stay in it.</b> Whatever leaves it (a link, Explore, a copy added from
 * either) and whatever reaches somebody who can't see the others there (a trainer's private client) carries
 * only {@link #WORKOUT_TYPES}.
 */
@Service
public class RoutineTags {

    /**
     * Huddle's own workout types, in the order they are listed. A person adds one as an ordinary tag with
     * that name. The app holds the same list and suggests one of them (utils/workoutType.js);
     * RoutineTagsTest checks the two agree.
     */
    public static final List<String> WORKOUT_TYPES = List.of("Full body", "Upper body", "Upper push", "Upper pull",
            "Lower body", "Core", "HIIT", "Cardio", "Mobility");

    private final TagService tagService;

    public RoutineTags(TagService tagService) {
        this.tagService = tagService;
    }

    /** What a save says about tags. Anything it doesn't say (an older build) stays as it is. */
    void write(AccountAccess access, Routine routine, RoutineRequest request) {
        if (request.tags() != null) {
            Set<Tag> wanted = new HashSet<>();
            for (String name : request.tags()) {
                if (name != null && !name.isBlank()) {
                    wanted.add(tagService.getOrCreate(access.accountId(), name, access.userId()));
                }
            }
            routine.getTags().retainAll(wanted);
            routine.getTags().addAll(wanted);
        }
        if (request.suggestedTagOff() != null) {
            routine.setSuggestedTagOff(request.suggestedTagOff());
        }
    }

    /** Copy to: every tag where the two people see each other's training, else only the workout types. */
    void copyWithin(AccountAccess access, Routine source, Routine copy) {
        boolean all = access.membersSeeEveryone() || source.getPerson().getId().equals(copy.getPerson().getId());
        source.getTags().stream().filter(tag -> all || workoutType(tag) != null).forEach(copy.getTags()::add);
        copy.setSuggestedTagOff(source.isSuggestedTagOff());
    }

    /** Add from a link or Explore: the workout types, as the adder's own household's tags. */
    void copyFromLink(AccountAccess access, Routine source, Routine copy) {
        for (String name : workoutTypesOf(source)) {
            // A household with no room for another tag still gets the routine.
            tagService.getOrCreateIfRoom(access.accountId(), name, access.userId()).ifPresent(copy.getTags()::add);
        }
        copy.setSuggestedTagOff(source.isSuggestedTagOff());
    }

    /** The workout types on a routine, spelled and ordered as Huddle's own list. */
    static List<String> workoutTypesOf(Routine routine) {
        List<String> on = routine.getTags().stream().map(RoutineTags::workoutType).toList();
        return WORKOUT_TYPES.stream().filter(on::contains).toList();
    }

    // Huddle's own name for this tag, or null. Any case, as SQL Server compares tag names.
    private static String workoutType(Tag tag) {
        return WORKOUT_TYPES.stream().filter(type -> type.equalsIgnoreCase(tag.getName())).findFirst().orElse(null);
    }
}
