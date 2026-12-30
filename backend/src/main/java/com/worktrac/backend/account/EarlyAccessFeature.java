package com.worktrac.backend.account;

import java.util.Arrays;
import java.util.Optional;

/**
 * An unreleased feature that can be switched on for one household at a time (V137,
 * {@code accounts.early_access}), from the admin portal, production included -- so Nate tries each
 * phase of the timed and family routines plan on his own household before anyone else sees it.
 *
 * <p><b>Releasing a feature is setting {@code released} to true here.</b> That turns it on for every
 * household at once and leaves the per-household lists alone; the key can be deleted later, once no
 * installed app build reads it.
 *
 * <p>The client learns which are on from {@code AccountDto.earlyAccess} (on /me, so offline from the
 * last one it saw), and the server refuses what a household doesn't have where it matters (a Family
 * routine, {@code RoutineService}). The client's switch is chrome; the server's check is the gate.
 *
 * <p>All three are RELEASED (the first two in Huddle 2.0, programs in 2.6): on for every household, free on every
 * plan. They stay here, rather than the gates being deleted, so that setting {@code released} back to false is the
 * kill switch -- and so installed app builds, which read {@code account.earlyAccess}, keep seeing them.
 */
public enum EarlyAccessFeature {

    /** Phase 2: the Family switch on a routine, and everyone's own targets ("Your targets"). */
    FAMILY_ROUTINES("family_routines", true),

    /** Phase 3: the Timed switch on a routine, its step settings, and the targets it shows. */
    TIMED_ROUTINES("timed_routines", true),

    /** Programs of several weeks: making one, and adding one somebody shared. */
    PROGRAMS("programs", true);

    private final String key;
    private final boolean released;

    EarlyAccessFeature(String key, boolean released) {
        this.key = key;
        this.released = released;
    }

    /** The name the client, the admin portal and the column use. Never rename one once shipped. */
    public String key() {
        return key;
    }

    public boolean released() {
        return released;
    }

    public static Optional<EarlyAccessFeature> fromKey(String key) {
        if (key == null) {
            return Optional.empty();
        }
        String trimmed = key.trim();
        return Arrays.stream(values()).filter(f -> f.key.equals(trimmed)).findFirst();
    }
}
