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
    // Each word is matched against all ~78 KB of help, about 3.5 µs a word (measured 2026-12-03:
    // 100 words 0.4 ms, 1,000 words 3.5 ms, 20,000 words 72 ms). Unbounded, one call carrying a
    // megabyte of distinct words held a request thread. The caps are set well above a person's
    // question passed along whole, filler words and all ("my son logged his sets in the basement
    // ... why?"): a 20-word cap dropped the end of exactly that, which is where the subject was.
    static final int MAX_SEARCH_CHARS = 1_000;
    static final int MAX_SEARCH_WORDS = 100;

    /** The words a search matches on: distinct, two letters or more, within the caps above. */
    static List<String> searchWords(String query) {
        return allWords(query.length() > MAX_SEARCH_CHARS ? query.substring(0, MAX_SEARCH_CHARS) : query)
                .limit(MAX_SEARCH_WORDS).toList();
    }

    /** Whether the caps left any of the query's words out, so the answer can say so. */
    static boolean searchWasCut(String query) {
        return query.length() > MAX_SEARCH_CHARS || allWords(query).limit(MAX_SEARCH_WORDS + 1L).count() > MAX_SEARCH_WORDS;
    }

    private static java.util.stream.Stream<String> allWords(String text) {
        return Arrays.stream(text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+"))
                .filter(w -> w.length() >= 2).distinct();
    }

    public record Section(String id, String title, String source, String text) {

        /** The first line, as the one-line summary in the section list. */
        String summary() {
            String first = text.lines().filter(l -> !l.isBlank() && !l.startsWith("|")).findFirst().orElse("");
            return first.length() <= 160 ? first : first.substring(0, 157) + "...";
        }
    }

    private final List<Section> sections;
    // Each section's title and text, lowercased once for search.
    private final List<String> titles;
    private final List<String> texts;

    public AiHelpLibrary() {
        this.sections = load();
        this.titles = sections.stream().map(s -> s.title().toLowerCase(Locale.ROOT)).toList();
        this.texts = sections.stream().map(s -> s.text().toLowerCase(Locale.ROOT)).toList();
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
     * The best few sections for some words, each with its lines that best match them. A word counts
     * for more the fewer sections mention it (inverse document frequency), and a title match counts
     * double, so "est 1rm reps" finds the PR rules first. The weighting is what lets a whole
     * question work: counted equally, its filler words ("the", "phone", "app", which nearly every
     * section has) outvoted its subject, and "... how does Huddle work out the Epley estimate"
     * came back with Offline, Logins and Logging.
     */
    public List<Map<String, Object>> search(String query) {
        List<String> words = searchWords(query);
        if (words.isEmpty()) return List.of();
        Map<String, Double> weights = new LinkedHashMap<>();
        for (String word : words) {
            int mentioning = 0;
            for (int i = 0; i < sections.size(); i++) {
                if (titles.get(i).contains(word) || texts.get(i).contains(word)) mentioning++;
            }
            // In no section: nothing to find. In every section: tells sections apart not at all.
            if (mentioning > 0) weights.put(word, Math.log((sections.size() + 1.0) / mentioning));
        }
        if (weights.isEmpty()) return List.of();
        record Hit(Section section, double score) {
        }
        List<Hit> hits = new ArrayList<>();
        for (int i = 0; i < sections.size(); i++) {
            double score = 0;
            for (Map.Entry<String, Double> word : weights.entrySet()) {
                if (titles.get(i).contains(word.getKey())) score += 2 * word.getValue();
                if (texts.get(i).contains(word.getKey())) score += word.getValue();
            }
            if (score > 0) hits.add(new Hit(sections.get(i), score));
        }
        hits.sort(Comparator.comparingDouble(Hit::score).reversed());
        List<Map<String, Object>> results = new ArrayList<>();
        for (Hit hit : hits.subList(0, Math.min(MAX_SEARCH_RESULTS, hits.size()))) {
            List<String> lines = bestLines(hit.section().text(), weights);
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", hit.section().id());
            result.put("title", hit.section().title());
            result.put("source", hit.section().source());
            result.put("matching_lines", lines);
            results.add(result);
        }
        return results;
    }

    /**
     * The section's lines that best match, by the same weights, shown in the section's own order.
     * Taking the FIRST matching lines filled the answer with whatever mentioned a filler word first.
     */
    private static List<String> bestLines(String text, Map<String, Double> weights) {
        List<String> lines = text.lines().toList();
        record Scored(int index, double score) {
        }
        return java.util.stream.IntStream.range(0, lines.size())
                .mapToObj(i -> {
                    String line = lines.get(i).toLowerCase(Locale.ROOT);
                    double score = weights.entrySet().stream()
                            .filter(w -> line.contains(w.getKey())).mapToDouble(Map.Entry::getValue).sum();
                    return new Scored(i, score);
                })
                .filter(s -> s.score() > 0)
                .sorted(Comparator.comparingDouble(Scored::score).reversed().thenComparingInt(Scored::index))
                .limit(MAX_LINES_PER_RESULT)
                .sorted(Comparator.comparingInt(Scored::index))
                .map(s -> lines.get(s.index()))
                .toList();
    }
}
