package com.worktrac.backend.reminder;

/**
 * One message from a trainer to a client's own login: a reminder from the roster, or (with a
 * {@code routineName}) a routine just put on their list, or (with a {@code programName}) a program started for them.
 *
 * <p>Plain types only: the outbox stores it through an ObjectMapper with no java.time module.
 */
public record ClientReminderEvent(Long userId, String email, Long personId, String trainerName, String routineName,
                                  String programName) {

    boolean isRoutine() {
        return routineName != null;
    }

    boolean isProgram() {
        return programName != null;
    }
}
