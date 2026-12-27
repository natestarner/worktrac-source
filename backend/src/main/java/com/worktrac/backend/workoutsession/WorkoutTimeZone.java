package com.worktrac.backend.workoutsession;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.ZoneId;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The time zone a device says a workout was recorded in: an IANA name we know, or null.
 *
 * <p>⚠️ Never a reason to refuse anything. It arrives on durable writes, where a 4xx discards the set for
 * good, so a missing, misspelled or too new name is simply not kept.
 *
 * <p>A name is stored exactly as the device sent it. Browsers and phones still disagree about renamed
 * zones (Asia/Calcutta and Asia/Kolkata), both names stay valid, and rewriting one is a guess about which
 * is current. Compare two zones by their rules, not by their names.
 *
 * <p>A bare offset ("+05:30") is refused although {@link ZoneId} reads it: it stops being right at the next
 * daylight saving change.
 */
final class WorkoutTimeZone {

    private static final Logger log = LoggerFactory.getLogger(WorkoutTimeZone.class);

    private static final Set<String> KNOWN = Set.copyOf(ZoneId.getAvailableZoneIds());

    // What may be written to a log: the shape of a zone name, and nothing a person could have typed at length.
    private static final Pattern NAME = Pattern.compile("[A-Za-z][A-Za-z0-9_+/-]{0,63}");

    private WorkoutTimeZone() {
    }

    static String known(String name) {
        if (name == null || name.isBlank()) {
            return null;
        }
        String trimmed = name.trim();
        if (KNOWN.contains(trimmed)) {
            return trimmed;
        }
        // Worth seeing: a zone newer than this Java's own list would show up here.
        log.info("Workout time zone not kept: {}", NAME.matcher(trimmed).matches() ? trimmed : "(not a name)");
        return null;
    }
}
