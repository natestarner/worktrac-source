package com.worktrac.backend.program;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

/** A week's name and note (V222), each null for none: "Easy week", "Leave two reps in the tank." */
@Embeddable
public record ProgramWeek(@Column(name = "name", length = NAME_MAX) String name,
                          @Column(name = "note", length = NOTE_MAX) String note) {

    public static final int NAME_MAX = 40;
    public static final int NOTE_MAX = 200;

    /** Blank is none. */
    static ProgramWeek of(String name, String note) {
        return new ProgramWeek(trimmed(name), trimmed(note));
    }

    boolean isEmpty() {
        return name == null && note == null;
    }

    private static String trimmed(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }
}
