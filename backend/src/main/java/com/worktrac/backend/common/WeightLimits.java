package com.worktrac.backend.common;

/**
 * The largest weight a column can hold. {@code workout_sets.weight},
 * {@code routine_step_targets.target_weight} and {@code check_ins.body_weight} are all
 * {@code DECIMAL(6,2)}, so 10000 does not fit, and SQL Server's overflow arrived as a
 * DataAccessException: a 503 "having trouble reaching your data" (GlobalExceptionHandler).
 *
 * <p>For a durable write that was the worst answer there is. shouldRetryWrite retries every 5xx
 * forever, so a mistyped 99999 lb set never saved, stayed "waiting to sync" while online, and held
 * the single serial outbox scope, so every set queued behind it stopped too (Duet, Dec 18, F11).
 * Refusing it as a 400 here ends its retries (the server's real answer) and unblocks the queue; the
 * client caps the boxes at the same number (frontend/src/utils/fieldLimits.js#maxWeight), so a
 * person can never send one. Tightening, but not a removal (api-compatibility.md): no value above
 * this ever saved, so no older build loses anything it could have stored.
 */
public final class WeightLimits {

    public static final String MAX = "9999.99";
    public static final String MESSAGE = "must be 9,999.99 or less";

    private WeightLimits() {
    }
}
