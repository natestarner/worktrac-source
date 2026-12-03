package com.worktrac.backend.aiconnect;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * What the get_help tool reads: the handbook, the family safety page and the privacy policy, as
 * plain-text sections.
 *
 * <p>⚠️ Never edit {@code help/huddle-help.json} by hand. It is GENERATED from the pages people read
 * (frontend/src/components/help/helpExport.test.jsx), and that test fails the build when the handbook
 * changes without it, so the AI can never explain the app differently from the app's own help.
 *
 * <p>Loaded once at startup and held in memory: about 75 KB, the same on every replica, no database.
 */
@Component
public class AiHelpLibrary {

    static final String RESOURCE = "help/huddle-help.json";
    private static final int MAX_SECTION_CHARS = 12_000;
    private static final int MAX_SEARCH_RESULTS = 3;
    private static final int MAX_LINES_PER_RESULT = 8;
    // A search is a few words. Unbounded, each word is matched against all ~75 KB of help, so one
    // call carrying a megabyte of distinct words held a request thread for a long time.
    static final int MAX_SEARCH_CHARS = 200;
    static final int MAX_SEARCH_WORDS = 20;

    public record Section(String id, String title, String source, String text) {

        /** The first line, as the one-line summary in the section list. */
        String summary() {
            String first = text.lines().filter(l -> !l.isBlank() && !l.startsWith("|")).findFirst().orElse("");
            return first.length() <= 160 ? first : first.substring(0, 157) + "...";
        }
    }

    private final List<Section> sections;

    public AiHelpLibrary() {
        this.sections = load();
    }

    private static List<Section> load() {
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            JsonNode root = new ObjectMapper().readTree(in);
            List<Section> loaded = new ArrayList<>();
            for (JsonNode node : root.path("sections")) {
                loaded.add(new Section(node.path("id").asText(), node.path("title").asText(),
                        node.path("source").asText(), node.path("text").asText()));
            }
            return List.copyOf(loaded);
        } catch (IOException e) {
            // Fail the boot: a missing export is a broken build, not something to serve around.
            throw new IllegalStateException("Could not read " + RESOURCE, e);
        }
    }

    public List<Section> sections() {
        return sections;
    }

    public Optional<Section> section(String id) {
        return sections.stream().filter(s -> s.id().equalsIgnoreCase(id)).findFirst();
    }

    /** The section's text, capped so one answer cannot crowd out the conversation. */
    static String capped(Section section) {
        String text = section.text();
        return text.length() <= MAX_SECTION_CHARS ? text
                : text.substring(0, MAX_SECTION_CHARS) + "\n[Shortened. Ask for a narrower topic with search.]";
    }

    /**
     * The best few sections for some words, each with only the lines that mention them. Ranked by how
     * many of the words appear (titles count double), so "est 1rm reps" finds the PR rules first.
     */
    public List<Map<String, Object>> search(String query) {
        String bounded = query.length() > MAX_SEARCH_CHARS ? query.substring(0, MAX_SEARCH_CHARS) : query;
        List<String> words = Arrays.stream(bounded.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+"))
                .filter(w -> w.length() >= 2).distinct().limit(MAX_SEARCH_WORDS).toList();
        if (words.isEmpty()) return List.of();
        record Hit(Section section, int score) {
        }
        List<Hit> hits = new ArrayList<>();
        for (Section section : sections) {
            String title = section.title().toLowerCase(Locale.ROOT);
            String text = section.text().toLowerCase(Locale.ROOT);
            int score = 0;
            for (String word : words) {
                if (title.contains(word)) score += 2;
                if (text.contains(word)) score += 1;
            }
            if (score > 0) hits.add(new Hit(section, score));
        }
        hits.sort(Comparator.comparingInt(Hit::score).reversed());
        List<Map<String, Object>> results = new ArrayList<>();
        for (Hit hit : hits.subList(0, Math.min(MAX_SEARCH_RESULTS, hits.size()))) {
            List<String> lines = hit.section().text().lines()
                    .filter(line -> words.stream().anyMatch(w -> line.toLowerCase(Locale.ROOT).contains(w)))
                    .limit(MAX_LINES_PER_RESULT)
                    .toList();
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", hit.section().id());
            result.put("title", hit.section().title());
            result.put("source", hit.section().source());
            result.put("matching_lines", lines);
            results.add(result);
        }
        return results;
    }
}
