package com.worktrac.backend.admin;

import com.worktrac.backend.admin.AdminWantedExercisesDto.Fix;
import com.worktrac.backend.admin.AdminWantedExercisesDto.Wanted;
import com.worktrac.backend.exercise.ExerciseAliasRepository;
import com.worktrac.backend.exercise.ExerciseSearch;
import com.worktrac.backend.exercise.ExerciseSearch.Text;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * The exercises people added as their own, by how many households wanted each: what to add to the library, or to its
 * other names, next.
 *
 * <p>⚠️ These are words people typed for themselves, so a name leaves this class only once {@link #MINIMUM_HOUSEHOLDS}
 * households have added it, and never with who they are.
 */
@Repository
public class WantedExercises {

    static final int MINIMUM_HOUSEHOLDS = 3;

    // Not one exercise, however many people add it.
    private static final List<Text> TOO_GENERAL = Stream.of("workout", "exercise", "training", "warm up", "cool down",
            "stretch", "stretching", "cardio", "abs", "core", "arms", "legs", "back", "chest", "shoulders", "full body",
            "upper body", "lower body", "weights", "circuit", "superset", "rest", "mobility", "test", "other")
            .map(Text::of).toList();

    private final JdbcTemplate jdbc;
    private final ExerciseAliasRepository aliasRepository;

    public WantedExercises(JdbcTemplate jdbc, ExerciseAliasRepository aliasRepository) {
        this.jdbc = jdbc;
        this.aliasRepository = aliasRepository;
    }

    private record LibraryExercise(String name, List<String> aliases, List<Text> names) {
        static LibraryExercise of(String name, List<String> aliases) {
            return new LibraryExercise(name, aliases, Stream.concat(Stream.of(name), aliases.stream()).map(Text::of).toList());
        }

        boolean isCalled(Text name) {
            return names.stream().anyMatch(name::isWhole);
        }

        boolean isAlmostCalled(Text name) {
            return names.stream().anyMatch(name::isSameNameAs);
        }
    }

    private record Added(String name, Text text, Set<Long> households) {
    }

    public AdminWantedExercisesDto report() {
        List<LibraryExercise> library = library();
        List<Wanted> shown = new ArrayList<>();
        int hidden = 0;
        Map<String, Set<Long>> names = householdsByName();
        // Huddle has gained these, or the name for them, since: nothing is left to do. Before the spellings are grouped,
        // or a misspelling many people use would go with the right one.
        names.keySet().removeIf(name -> {
            Text text = Text.of(name);
            return library.stream().anyMatch(e -> e.isCalled(text));
        });
        for (Added added : oneNamePerExercise(names)) {
            if (added.households().size() < MINIMUM_HOUSEHOLDS) {
                hidden++;
            } else {
                shown.add(withFix(added, library));
            }
        }
        shown.sort(Comparator.comparingInt(Wanted::households).reversed()
                .thenComparing(Wanted::name, String.CASE_INSENSITIVE_ORDER));
        return new AdminWantedExercisesDto(MINIMUM_HOUSEHOLDS, hidden, shown);
    }

    private static Wanted withFix(Added added, List<LibraryExercise> library) {
        List<LibraryExercise> fits = library.stream().filter(e -> e.isAlmostCalled(added.text())).toList();
        if (fits.isEmpty()) {
            fits = ExerciseSearch.withEveryWord(library, added.name(), LibraryExercise::name, LibraryExercise::aliases);
        }
        // One word that several exercises share ("Press") names none of them.
        boolean tooGeneral = TOO_GENERAL.stream().anyMatch(added.text()::isWhole)
                || (added.text().words().size() == 1 && fits.size() > 1);
        Fix fix = tooGeneral ? Fix.IGNORE : fits.isEmpty() ? Fix.MISSING : Fix.OTHER_NAME;
        return new Wanted(added.name(), added.households().size(), fix,
                fix == Fix.OTHER_NAME ? fits.get(0).name() : null);
    }

    // The spelling most households used stands for the others, so a rarer one is never what is shown.
    private static List<Added> oneNamePerExercise(Map<String, Set<Long>> householdsByName) {
        List<Added> result = new ArrayList<>();
        householdsByName.entrySet().stream()
                .sorted(Comparator.<Map.Entry<String, Set<Long>>>comparingInt(e -> -e.getValue().size())
                        .thenComparing(Map.Entry::getKey))
                .forEach(entry -> {
                    Text text = Text.of(entry.getKey());
                    result.stream().filter(kept -> kept.text().isSameNameAs(text)).findFirst()
                            .ifPresentOrElse(kept -> kept.households().addAll(entry.getValue()),
                                    () -> result.add(new Added(entry.getKey(), text, new HashSet<>(entry.getValue()))));
                });
        return result;
    }

    // Left out: Huddle's own households, and an exercise that came with somebody's shared routine, which was their
    // word and not this household's (V229; 'fills' means the household had it first).
    private Map<String, Set<Long>> householdsByName() {
        Map<String, Set<Long>> result = new HashMap<>();
        jdbc.query("""
                SELECT DISTINCT e.account_id, e.name
                FROM exercises e
                JOIN accounts a ON a.id = e.account_id
                WHERE e.is_deleted = 0
                  AND NOT EXISTS (SELECT 1 FROM exercise_sources s WHERE s.exercise_id = e.id AND s.link <> 'fills')
                  AND NOT %s
                """.formatted(AdminObservabilityRepository.OWN_HOUSEHOLD), rs -> {
            result.computeIfAbsent(rs.getString("name").trim(), name -> new HashSet<>()).add(rs.getLong("account_id"));
        });
        return result;
    }

    private List<LibraryExercise> library() {
        Map<Long, List<String>> aliases = aliasRepository.byExercise();
        return jdbc.query("SELECT id, name FROM exercises WHERE account_id IS NULL AND is_deleted = 0 ORDER BY name, id",
                (rs, row) -> LibraryExercise.of(rs.getString("name"), aliases.getOrDefault(rs.getLong("id"), List.of())));
    }
}
