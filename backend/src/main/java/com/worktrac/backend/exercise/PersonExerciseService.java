package com.worktrac.backend.exercise;

import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.quota.QuotaService;
import com.worktrac.backend.tag.Tag;
import com.worktrac.backend.tag.TagService;
import com.worktrac.backend.workoutset.WorkoutSetRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

// Everything that is "this person's relationship to an exercise": their Log-picker list
// (favorites UNION logged), favoriting, filing into their own categories, and the custom
// setup-field overlay. None of it mutates the shared Exercise row.
@Service
public class PersonExerciseService {

    private final PersonExerciseRepository personExerciseRepository;
    private final PersonExerciseFieldRepository personExerciseFieldRepository;
    private final TagService tagService;
    private final WorkoutSetRepository workoutSetRepository;
    private final PersonService personService;
    private final QuotaService quotaService;
    private final ExerciseAttributionResolver attributionResolver;
    private final ExerciseVisibility visibility;
    private final ExerciseRepository exerciseRepository;

    public PersonExerciseService(PersonExerciseRepository personExerciseRepository,
                                  PersonExerciseFieldRepository personExerciseFieldRepository,
                                  TagService tagService,
                                  WorkoutSetRepository workoutSetRepository,
                                  PersonService personService,
                                  QuotaService quotaService,
                                  ExerciseAttributionResolver attributionResolver,
                                  ExerciseVisibility visibility,
                                  ExerciseRepository exerciseRepository) {
        this.personExerciseRepository = personExerciseRepository;
        this.personExerciseFieldRepository = personExerciseFieldRepository;
        this.tagService = tagService;
        this.workoutSetRepository = workoutSetRepository;
        this.personService = personService;
        this.quotaService = quotaService;
        this.attributionResolver = attributionResolver;
        this.visibility = visibility;
        this.exerciseRepository = exerciseRepository;
    }

    // The person's Log picker: every exercise they've favorited, logged a set for, left a
    // standing note on, set a bar for, tagged, or added a custom setup field to -- carrying their
    // personalization. Anything else in the catalog is reachable only via search. Each of
    // note/tags/customFields has to count here the same way favoriting does -- otherwise that
    // personalization is set on an exercise the person hasn't favorited/logged yet, and it
    // becomes unreachable through the picker afterward (personExercises.find() would miss it
    // and fall back to the personalization-less catalog DTO), making it effectively invisible
    // right after saving it. See PersonExercise's class comment for the same invariant.
    @Transactional(readOnly = true)
    public List<PersonExerciseDto> listForPerson(AccountAccess access, Long personId) {
        Person person = personService.requireVisiblePerson(personId, access);

        Map<Long, PersonExercise> byExerciseId = new HashMap<>();
        Set<Long> pickerIds = new HashSet<>();
        // Tags and custom fields are read for every row below: load them up front, not per row.
        for (PersonExercise pe : personExerciseRepository.findWithPersonalizationByPersonId(person.getId())) {
            Long exId = pe.getExercise().getId();
            byExerciseId.put(exId, pe);
            boolean personalized = pe.isFavorite()
                    || (pe.getNote() != null && !pe.getNote().isBlank())
                    || !pe.getTags().isEmpty()
                    || pe.getShowPlates() != null || pe.getBarWeight() != null
                    || !pe.getCustomFields().isEmpty();
            if (personalized) {
                pickerIds.add(exId);
            }
        }
        pickerIds.addAll(workoutSetRepository.findDistinctExerciseIdsByPerson(person.getId()));
        // Saving a routine stars nothing (Nate, 2026-12-26), so for a private client this list must still
        // carry what only their routines have: an exercise another client made is not in the catalogue
        // they are sent, and a step the app can't find is a step that won't open.
        Set<Long> onlyInRoutines = new HashSet<>();
        if (!ExerciseVisibility.seesWholeCatalogue(access)) {
            onlyInRoutines.addAll(exerciseRepository.findIdsInRoutinesOf(person.getId()));
            onlyInRoutines.removeAll(pickerIds);
        }
        Set<Long> ids = new HashSet<>(pickerIds);
        ids.addAll(onlyInRoutines);
        if (ids.isEmpty()) {
            return List.of();
        }

        // The id routes' rule (ExerciseVisibility), so a favourite a private client made by probing
        // another client's exercise id before that rule existed drops out here (Duet loop 3, P1),
        // while an exercise a trainer put into their own sets or routines stays.
        List<Exercise> visible = visibility.usableAmong(access, person.getId(), ids).stream()
                .filter(ex -> !ex.isDeleted())
                .filter(ex -> !(ex.isGlobal() && onlyInRoutines.contains(ex.getId()))) // the library is in every catalogue
                .sorted(Comparator.comparing(Exercise::getName, String.CASE_INSENSITIVE_ORDER))
                .toList();
        // ⚠️ Resolved ONCE, outside the mapping -- per-row it is an N+1 across the picker.
        Map<Long, ExerciseAttribution> attribution = attributionResolver.resolve(access, visible);
        return visible.stream()
                .map(ex -> PersonExerciseDto.of(ex, byExerciseId.get(ex.getId()),
                        attribution.get(ex.getId()), onlyInRoutines.contains(ex.getId())))
                .toList();
    }

    @Transactional
    public PersonExerciseDto setFavorite(AccountAccess access, Long personId, Long exerciseId, boolean favorite) {
        Person person = personService.requireWritablePerson(personId, access);
        Exercise exercise = visibility.requireUsable(access, person.getId(), exerciseId);
        PersonExercise pe = getOrCreate(person, exercise);
        pe.setFavorite(favorite);
        return PersonExerciseDto.of(exercise, pe, attributionResolver.resolveOne(access, exercise));
    }

    // Free-text tagging: each name is upserted into the account's shared vocabulary, then the
    // person's tag set for this exercise is replaced with exactly those tags. An empty list
    // clears them.
    @Transactional
    public PersonExerciseDto setTags(AccountAccess access, Long personId, Long exerciseId, List<String> tagNames) {
        Person person = personService.requireWritablePerson(personId, access);
        Exercise exercise = visibility.requireUsable(access, person.getId(), exerciseId);
        Set<Tag> resolved = new HashSet<>();
        if (tagNames != null) {
            for (String name : tagNames) {
                if (name != null && !name.trim().isEmpty()) {
                    resolved.add(tagService.getOrCreate(access.accountId(), name, access.userId()));
                }
            }
        }
        PersonExercise pe = getOrCreate(person, exercise);
        pe.getTags().clear();
        pe.getTags().addAll(resolved);
        return PersonExerciseDto.of(exercise, pe, attributionResolver.resolveOne(access, exercise));
    }

    // The standing per-person note: a blank/whitespace-only value clears it back to null
    // rather than storing an empty string.
    @Transactional
    public PersonExerciseDto setNote(AccountAccess access, Long personId, Long exerciseId, String note) {
        Person person = personService.requireWritablePerson(personId, access);
        Exercise exercise = visibility.requireUsable(access, person.getId(), exerciseId);
        PersonExercise pe = getOrCreate(person, exercise);
        String trimmed = note == null ? "" : note.trim();
        pe.setNote(trimmed.isEmpty() ? null : trimmed);
        return PersonExerciseDto.of(exercise, pe, attributionResolver.resolveOne(access, exercise));
    }

    @Transactional
    public PersonExerciseDto setPlates(AccountAccess access, Long personId, Long exerciseId,
                                       PersonExercisePlatesRequest request) {
        Person person = personService.requireWritablePerson(personId, access);
        Exercise exercise = visibility.requireUsable(access, person.getId(), exerciseId);
        PersonExercise pe = getOrCreate(person, exercise);
        pe.setPlates(request.showPlates(), request.barWeight(), request.barUnit());
        return PersonExerciseDto.of(exercise, pe, attributionResolver.resolveOne(access, exercise));
    }

    // Additive personalization, for the CSV/Excel importer (called with an already-resolved,
    // already-owned person/exercise).
    //
    // ⚠️ This exists BECAUSE setTags above replaces the whole tag set. An import must never remove
    // a tag, a note or a favorite the person already has: the file may be months old, and the only
    // thing it can honestly claim is what it does contain, never the absence of anything. So:
    // tags are unioned, a note is written only where there is none, and favorite is only ever
    // turned on. Anything already there wins, and the preview reports what was left alone.
    //
    // Returns what was actually applied, so the import summary can distinguish "we set your note"
    // from "you already had one".
    @Transactional
    // importingUserId stamps any tag this import invents into the household vocabulary. Import is
    // IMPORT_DATA, which is owner-only, so in practice this is always the owner -- passed through
    // rather than assumed, so the stamp stays true if that ever changes.
    public PersonalizationApplied applyImportedPersonalization(Long accountId, Long importingUserId, Person person,
                                                                Exercise exercise, String note, boolean favorite,
                                                                List<String> tagNames) {
        PersonExercise pe = getOrCreate(person, exercise);

        boolean noteApplied = false;
        boolean noteSkipped = false;
        if (note != null && !note.isBlank()) {
            if (pe.getNote() == null || pe.getNote().isBlank()) {
                pe.setNote(note.trim());
                noteApplied = true;
            } else {
                noteSkipped = true;
            }
        }

        boolean favoriteApplied = false;
        if (favorite && !pe.isFavorite()) {
            pe.setFavorite(true);
            favoriteApplied = true;
        }

        int tagsAdded = 0;
        List<String> newTagNames = new ArrayList<>();
        if (tagNames != null) {
            Set<String> existing = pe.getTags().stream()
                    .map(t -> t.getName().toLowerCase(java.util.Locale.ROOT))
                    .collect(Collectors.toSet());
            for (String name : tagNames) {
                if (name == null || name.isBlank() || existing.contains(name.trim().toLowerCase(java.util.Locale.ROOT))) {
                    continue;
                }
                boolean isNewToAccount = tagService.find(accountId, name.trim()).isEmpty();
                Tag tag = tagService.getOrCreate(accountId, name.trim(), importingUserId);
                pe.getTags().add(tag);
                existing.add(tag.getName().toLowerCase(java.util.Locale.ROOT));
                tagsAdded++;
                if (isNewToAccount) {
                    newTagNames.add(tag.getName());
                }
            }
        }

        return new PersonalizationApplied(noteApplied, noteSkipped, favoriteApplied, tagsAdded, newTagNames);
    }

    public record PersonalizationApplied(boolean noteApplied, boolean noteSkipped, boolean favoriteApplied,
                                          int tagsAdded, List<String> newTagNames) {
    }

    @Transactional(readOnly = true)
    public List<PersonExerciseFieldDto> listCustomFields(AccountAccess access, Long personId, Long exerciseId) {
        Person person = personService.requireVisiblePerson(personId, access);
        visibility.requireUsable(access, person.getId(), exerciseId);
        return personExerciseRepository.findByPerson_IdAndExercise_Id(person.getId(), exerciseId)
                .map(pe -> personExerciseFieldRepository.findByPersonExercise_IdOrderBySortOrderAsc(pe.getId()).stream()
                        .map(PersonExerciseFieldDto::from)
                        .toList())
                .orElse(List.of());
    }

    @Transactional
    public PersonExerciseFieldDto addCustomField(AccountAccess access, Long personId, Long exerciseId, String name) {
        if (name == null || name.trim().isEmpty()) {
            throw new IllegalArgumentException("Field name must not be blank");
        }
        Person person = personService.requireWritablePerson(personId, access);
        Exercise exercise = visibility.requireUsable(access, person.getId(), exerciseId);
        PersonExercise pe = getOrCreate(person, exercise);
        quotaService.requireCustomFieldCapacity(access.accountId(),
                personExerciseFieldRepository.countByPersonExercise_Id(pe.getId()));
        int nextOrder = personExerciseFieldRepository.findByPersonExercise_IdOrderBySortOrderAsc(pe.getId()).size();
        PersonExerciseField field = personExerciseFieldRepository.save(new PersonExerciseField(pe, name.trim(), nextOrder));
        return PersonExerciseFieldDto.from(field);
    }

    @Transactional
    public PersonExerciseFieldDto updateCustomField(AccountAccess access, Long personId, Long exerciseId, Long fieldId,
                                                     String name, String value) {
        Person person = personService.requireWritablePerson(personId, access);
        visibility.requireUsable(access, person.getId(), exerciseId);
        PersonExerciseField field = requireField(person, exerciseId, fieldId);
        if (name != null && !name.trim().isEmpty()) {
            field.setName(name.trim());
        }
        if (value != null) {
            field.setValue(value.trim());
        }
        return PersonExerciseFieldDto.from(field);
    }

    @Transactional
    public void deleteCustomField(AccountAccess access, Long personId, Long exerciseId, Long fieldId) {
        Person person = personService.requireWritablePerson(personId, access);
        visibility.requireUsable(access, person.getId(), exerciseId);
        personExerciseFieldRepository.delete(requireField(person, exerciseId, fieldId));
    }

    private PersonExerciseField requireField(Person person, Long exerciseId, Long fieldId) {
        PersonExercise pe = personExerciseRepository.findByPerson_IdAndExercise_Id(person.getId(), exerciseId)
                .orElseThrow(() -> new NotFoundException("We couldn't find that custom field."));
        return personExerciseFieldRepository.findByIdAndPersonExercise_Id(fieldId, pe.getId())
                .orElseThrow(() -> new NotFoundException("We couldn't find that custom field."));
    }

    private PersonExercise getOrCreate(Person person, Exercise exercise) {
        return personExerciseRepository.findByPerson_IdAndExercise_Id(person.getId(), exercise.getId())
                .orElseGet(() -> personExerciseRepository.save(new PersonExercise(person, exercise)));
    }

}
