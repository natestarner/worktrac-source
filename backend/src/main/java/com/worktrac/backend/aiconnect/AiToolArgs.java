package com.worktrac.backend.aiconnect;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Reads one tool call's arguments. Every problem is a {@link AiToolGuard.ToolInputException} worded
 * for the AI to fix and retry -- never a stack trace.
 */
final class AiToolArgs {

    private final Map<String, Object> args;

    AiToolArgs(Map<String, Object> args) {
        this.args = args == null ? Map.of() : args;
    }

    String string(String name) {
        Object value = args.get(name);
        if (value == null) return null;
        String text = String.valueOf(value).strip();
        return text.isEmpty() ? null : text;
    }

    String requiredString(String name) {
        String value = string(name);
        if (value == null) throw new AiToolGuard.ToolInputException("'" + name + "' is required.");
        return value;
    }

    Long id(String name) {
        Object value = args.get(name);
        if (value == null) return null;
        if (value instanceof Number number) return number.longValue();
        try {
            return Long.valueOf(String.valueOf(value).strip());
        } catch (NumberFormatException e) {
            throw new AiToolGuard.ToolInputException("'" + name + "' must be a number (an id from get_household "
                    + "or search_exercises).");
        }
    }

    Long requiredId(String name) {
        Long value = id(name);
        if (value == null) throw new AiToolGuard.ToolInputException("'" + name + "' is required.");
        return value;
    }

    /**
     * A list of ids, each once, in the order given. An id repeated by the caller ({@code people:
     * [5, 5]}) is read once: kept twice, every per-person total summed that person's sets twice,
     * and the AI then quoted the doubled numbers as fact.
     */
    List<Long> ids(String name, int max) {
        Object value = args.get(name);
        Set<Long> result = new LinkedHashSet<>();
        if (value == null) return List.of();
        if (!(value instanceof List<?> list)) {
            throw new AiToolGuard.ToolInputException("'" + name + "' must be a list of ids.");
        }
        for (Object item : list) {
            if (item instanceof Number number) {
                result.add(number.longValue());
            } else {
                try {
                    result.add(Long.valueOf(String.valueOf(item).strip()));
                } catch (NumberFormatException e) {
                    throw new AiToolGuard.ToolInputException("'" + name + "' must be a list of ids.");
                }
            }
        }
        if (result.size() > max) {
            throw new AiToolGuard.ToolInputException("'" + name + "' takes at most " + max + " items per call.");
        }
        return List.copyOf(result);
    }

    List<String> strings(String name, int max) {
        Object value = args.get(name);
        List<String> result = new ArrayList<>();
        if (value == null) return result;
        if (value instanceof List<?> list) {
            for (Object item : list) {
                if (item != null && !String.valueOf(item).isBlank()) result.add(String.valueOf(item).strip());
            }
        } else if (!String.valueOf(value).isBlank()) {
            result.add(String.valueOf(value).strip());
        }
        if (result.size() > max) {
            throw new AiToolGuard.ToolInputException("'" + name + "' takes at most " + max + " items per call.");
        }
        return result;
    }

    List<String> choices(String name, List<String> allowed, int max) {
        List<String> values = strings(name, max).stream().map(v -> v.toLowerCase(Locale.ROOT)).toList();
        for (String value : values) {
            if (!allowed.contains(value)) {
                throw new AiToolGuard.ToolInputException("'" + name + "' must be from: " + String.join(", ", allowed)
                        + ". Got '" + value + "'.");
            }
        }
        return values;
    }

    String choice(String name, List<String> allowed) {
        String value = string(name);
        if (value == null) return null;
        value = value.toLowerCase(Locale.ROOT);
        if (!allowed.contains(value)) {
            throw new AiToolGuard.ToolInputException("'" + name + "' must be one of: " + String.join(", ", allowed) + ".");
        }
        return value;
    }

    LocalDate date(String name) {
        String value = string(name);
        if (value == null) return null;
        try {
            return LocalDate.parse(value.length() > 10 ? value.substring(0, 10) : value);
        } catch (DateTimeException e) {
            throw new AiToolGuard.ToolInputException("'" + name + "' must be a date like 2026-03-31.");
        }
    }

    int integer(String name, int defaultValue, int min, int max) {
        Long value = id(name);
        if (value == null) return defaultValue;
        return (int) Math.max(min, Math.min(max, value));
    }

    boolean flag(String name) {
        Object value = args.get(name);
        return value instanceof Boolean b ? b : value != null && "true".equalsIgnoreCase(String.valueOf(value));
    }

    /** The caller's zone, or the one the AI passed if it is a real IANA zone. */
    ZoneId zone(ZoneId fallback) {
        String value = string("time_zone");
        if (value == null) return fallback;
        try {
            return ZoneId.of(value);
        } catch (DateTimeException e) {
            throw new AiToolGuard.ToolInputException("'time_zone' must be an IANA zone like America/Chicago.");
        }
    }
}
