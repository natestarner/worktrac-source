package com.worktrac.backend.routine;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * The complete description of a routine — every exercise, in order, with whatever is prescribed.
 *
 * <p>{@code exercises} is ordered: it defines both which exercises belong to the routine and the
 * order stepping through it walks them in.
 *
 * <p>The targets on each row are the targets of the PERSON in the path (phase 2a,
 * {@code routine_step_targets}): saving a routine from Max's list writes Max's own targets and
 * nobody else's.
 *
 * <p>⚠️ It was {@code List<Long> exerciseIds} until targets existed. {@code update} rebuilds the
 * routine from this request, so a shape that could not carry a target would have wiped every target
 * on a routine whenever it was renamed or reordered. <b>This request is the whole truth: a client
 * that reads targets must send them back.</b>
 */
public record RoutineRequest(
        @NotBlank @Size(max = 200, message = "must be 200 characters or fewer") String name,
        @NotEmpty @Size(max = 100, message = "cannot hold more than 100 exercises")
        List<@Valid RoutineExerciseRequest> exercises,
        // The Family switch (phase 2a). Null means "leave it as it is", which is what every build from
        // before family routines sends: an older build saving a routine never turns Family off (the
        // plan's "the server keeps ... what it doesn't send"). A new routine with null is not Family.
        Boolean family) {

    /** The ids alone, in order — what exercise resolution and favouriting need. */
    public List<Long> exerciseIds() {
        return exercises.stream().map(RoutineExerciseRequest::exerciseId).toList();
    }
}
