package com.worktrac.backend.routine;

/**
 * "Pat S.": how a shared routine names who shared it (Duet loop 2). People have one free-text name,
 * so this is its first word and the first letter of its last word; a one-word name ("Pat", "Dad")
 * shows as typed. Nothing else of the person or household is ever shown with a shared link.
 */
public final class SharedByName {

    static final int MAX = 100;

    private SharedByName() {
    }

    public static String of(String personName) {
        if (personName == null || personName.isBlank()) {
            return "Someone";
        }
        // Huddle's logo stands beside this name, so nobody else goes by it (TypeLine.jsx).
        if (personName.trim().equalsIgnoreCase("Huddle")) {
            return "Someone";
        }
        String[] words = personName.trim().split("\\s+");
        String first = words[0];
        String label = first;
        if (words.length > 1) {
            String last = words[words.length - 1];
            label = first + " " + new String(Character.toChars(Character.toUpperCase(last.codePointAt(0)))) + ".";
        }
        return label.length() > MAX ? label.substring(0, MAX) : label;
    }
}
