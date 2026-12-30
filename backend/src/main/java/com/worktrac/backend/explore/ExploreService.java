package com.worktrac.backend.explore;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.exercise.ExerciseImageRepository;
import com.worktrac.backend.exercise.ExerciseMuscles;
import com.worktrac.backend.program.Program;
import com.worktrac.backend.program.ProgramRepository;
import com.worktrac.backend.program.ProgramShareService;
import com.worktrac.backend.program.SharedProgramDto;
import com.worktrac.backend.routine.Routine;
import com.worktrac.backend.routine.RoutineRepository;
import com.worktrac.backend.routine.RoutineShareService;
import com.worktrac.backend.routine.SharedRoutineDto;
import com.worktrac.backend.user.User;
import com.worktrac.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Explore (Duet loop 2, the hand-off's phase 4): the Huddle creator's routines and programs that an admin
 * switched on, shown to every signed-in login on every plan.
 *
 * <p>A routine or program shows only while all three hold: its gallery row says shown, it still has a live share
 * code (Explore cards open its shared page, and Add is the shared link's Add), and it is still the
 * creator login's own. The creator's login is the per-environment "Huddle login" on the creators row
 * ({@link Creator#getLoginUserId()}): unset, Explore is empty and the app hides it.
 *
 * <p>Every signed-in launch asks for it, so the answer is cached here for a minute and dropped on any
 * admin change. Per replica, like everything in-process: another replica may show the old list for up
 * to that minute, which costs nothing.
 */
@Service
public class ExploreService {

    private static final String KEY = "gallery";

    private final CreatorRepository creatorRepository;
    private final RoutineGalleryRepository galleryRepository;
    private final RoutineRepository routineRepository;
    private final RoutineShareService shareService;
    private final ExerciseImageRepository imageRepository;
    private final ProgramGalleryRepository programGalleryRepository;
    private final ProgramRepository programRepository;
    private final ProgramShareService programShareService;
    private final UserRepository userRepository;
    private final Covers covers;
    private final Clock clock;
    private final Cache<String, GalleryDto> cache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofMinutes(1)).maximumSize(1).build();

    public ExploreService(CreatorRepository creatorRepository, RoutineGalleryRepository galleryRepository,
                          RoutineRepository routineRepository, RoutineShareService shareService,
                          ExerciseImageRepository imageRepository, ProgramGalleryRepository programGalleryRepository,
                          ProgramRepository programRepository, ProgramShareService programShareService,
                          UserRepository userRepository, Covers covers, Clock clock) {
        this.creatorRepository = creatorRepository;
        this.galleryRepository = galleryRepository;
        this.routineRepository = routineRepository;
        this.shareService = shareService;
        this.imageRepository = imageRepository;
        this.programGalleryRepository = programGalleryRepository;
        this.programRepository = programRepository;
        this.programShareService = programShareService;
        this.userRepository = userRepository;
        this.covers = covers;
        this.clock = clock;
    }

    // ── What the app shows ─────────────────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public GalleryDto gallery() {
        return cache.get(KEY, key -> load());
    }

    private GalleryDto load() {
        Optional<Creator> found = creatorRepository.findByKey(Creator.HUDDLE);
        if (found.isEmpty() || found.get().getLoginUserId() == null) {
            return GalleryDto.EMPTY;
        }
        Creator creator = found.get();
        List<SharedRoutineDto> routines = routinesOf(creator);
        List<SharedProgramDto> programs = programsOf(creator);
        if (routines.isEmpty() && programs.isEmpty()) {
            return GalleryDto.EMPTY;
        }
        return new GalleryDto(new SharedRoutineDto.Creator(creator.getKey(), creator.getDisplayName(),
                creator.getPhotoFocus()), routines, programs);
    }

    private List<SharedRoutineDto> routinesOf(Creator creator) {
        List<RoutineGalleryEntry> shown = galleryRepository.findByCreatorIdAndShownTrue(creator.getId());
        if (shown.isEmpty()) {
            return List.of();
        }
        Map<Long, Routine> byId = routineRepository
                .findWithStepsByIdIn(shown.stream().map(RoutineGalleryEntry::getRoutineId).toList()).stream()
                .collect(Collectors.toMap(Routine::getId, Function.identity()));
        Map<Long, String> imageKeys = imageRepository.forExercises(
                RoutineShareService.exerciseIds(byId.values()));
        Map<Long, ExerciseMuscles> muscles = shareService.musclesOf(byId.values());
        Map<Long, CoverDto> photos = covers.ofShared(byId.keySet(), Optional.of(creator));
        return shown.stream()
                .sorted(Comparator.comparingInt(RoutineGalleryEntry::getSortOrder)
                        .thenComparing(RoutineGalleryEntry::getRoutineId))
                .map(entry -> byId.get(entry.getRoutineId()))
                .filter(routine -> routine != null && isCreators(routine, creator) && shareService.isLive(routine))
                .map(routine -> shareService.toShared(routine, Optional.of(creator), imageKeys, muscles,
                        photos.get(routine.getId())))
                .toList();
    }

    private List<SharedProgramDto> programsOf(Creator creator) {
        List<ProgramGalleryEntry> shown = programGalleryRepository.findByCreatorIdAndShownTrue(creator.getId());
        if (shown.isEmpty()) {
            return List.of();
        }
        Map<Long, Program> byId = programRepository
                .findWithWorkoutsByIdIn(shown.stream().map(ProgramGalleryEntry::getProgramId).toList()).stream()
                .collect(Collectors.toMap(Program::getId, Function.identity()));
        return shown.stream()
                .sorted(Comparator.comparingInt(ProgramGalleryEntry::getSortOrder)
                        .thenComparing(ProgramGalleryEntry::getProgramId))
                .map(entry -> byId.get(entry.getProgramId()))
                .filter(program -> program != null && creator.getLoginUserId().equals(program.getCreatedByUserId())
                        && programShareService.isLive(program))
                .map(program -> programShareService.toShared(program, Optional.of(creator)))
                .toList();
    }

    private static boolean isCreators(Routine routine, Creator creator) {
        return creator.getLoginUserId().equals(routine.getCreatedByUserId());
    }

    // ── The admin Explore page ─────────────────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public AdminExploreDto adminView() {
        Creator creator = huddle();
        if (creator.getLoginUserId() == null) {
            return new AdminExploreDto(null, List.of(), List.of());
        }
        String email = userRepository.findById(creator.getLoginUserId()).map(User::getEmail).orElse(null);
        Map<Long, RoutineGalleryEntry> entries = galleryRepository.findByCreatorIdAndShownTrue(creator.getId()).stream()
                .collect(Collectors.toMap(RoutineGalleryEntry::getRoutineId, Function.identity()));
        List<AdminExploreDto.Row> rows = routineRepository.findInOwnListsOf(creator.getLoginUserId()).stream()
                .filter(routine -> isCreators(routine, creator))
                .map(routine -> new AdminExploreDto.Row(routine.getId(), routine.getName(),
                        (int) routine.getExercises().stream().map(step -> step.getExercise().getId()).distinct().count(),
                        entries.containsKey(routine.getId()) && entries.get(routine.getId()).isShown(),
                        routine.getShareCode() != null))
                .toList();
        Map<Long, ProgramGalleryEntry> programEntries = programGalleryRepository.findByCreatorIdAndShownTrue(creator.getId()).stream()
                .collect(Collectors.toMap(ProgramGalleryEntry::getProgramId, Function.identity()));
        List<AdminExploreDto.ProgramRow> programs = programRepository.findInOwnListsOf(creator.getLoginUserId()).stream()
                .map(program -> new AdminExploreDto.ProgramRow(program.getId(), program.getName(),
                        program.getWorkouts().getLast().getWeek() * program.getTimesAround(),
                        program.getWorkouts().size() * program.getTimesAround(),
                        programEntries.containsKey(program.getId()) && programEntries.get(program.getId()).isShown(),
                        program.getShareCode() != null))
                .toList();
        return new AdminExploreDto(email, rows, programs);
    }

    /** Names the Huddle login by email, or (blank) clears it, which hides Explore. 404 for an unknown email. */
    @Transactional
    public AdminExploreDto setLogin(String email) {
        Creator creator = huddle();
        if (email == null || email.isBlank()) {
            creator.setLoginUserId(null);
        } else {
            User user = userRepository.findByEmail(email.trim().toLowerCase())
                    .orElseThrow(() -> new NotFoundException("No login uses that email."));
            creator.setLoginUserId(user.getId());
        }
        creatorRepository.saveAndFlush(creator);
        cache.invalidateAll();
        return adminView();
    }

    /**
     * The "Show in Explore" switch. Turning it on gives the routine a share code if it has none, since
     * Explore cards open the shared page. Turning it off leaves the link as it is (it may be shared
     * elsewhere too). Only the Huddle login's own routines: anything else is a 404.
     */
    @Transactional
    public AdminExploreDto setShown(Long routineId, boolean shown) {
        Creator creator = huddle();
        if (creator.getLoginUserId() == null) {
            throw new NotFoundException("Set the Huddle login first.");
        }
        Routine routine = routineRepository.findInOwnListsOf(creator.getLoginUserId()).stream()
                .filter(r -> r.getId().equals(routineId) && isCreators(r, creator))
                .findFirst()
                .orElseThrow(() -> new NotFoundException("That routine isn't one of the Huddle login's."));
        if (shown) {
            shareService.shareForExplore(routine);
        }
        RoutineGalleryEntry entry = galleryRepository.findById(routineId)
                .orElseGet(() -> new RoutineGalleryEntry(routineId, creator.getId(), clock.instant()));
        entry.show(shown, clock.instant());
        galleryRepository.saveAndFlush(entry);
        cache.invalidateAll();
        return adminView();
    }

    /** The same switch for one of the Huddle login's programs. */
    @Transactional
    public AdminExploreDto setProgramShown(Long programId, boolean shown) {
        Creator creator = huddle();
        if (creator.getLoginUserId() == null) {
            throw new NotFoundException("Set the Huddle login first.");
        }
        Program program = programRepository.findInOwnListsOf(creator.getLoginUserId()).stream()
                .filter(p -> p.getId().equals(programId))
                .findFirst()
                .orElseThrow(() -> new NotFoundException("That program isn't one of the Huddle login's."));
        if (shown) {
            programShareService.shareForExplore(program);
        }
        ProgramGalleryEntry entry = programGalleryRepository.findById(programId)
                .orElseGet(() -> new ProgramGalleryEntry(programId, creator.getId(), clock.instant()));
        entry.show(shown, clock.instant());
        programGalleryRepository.saveAndFlush(entry);
        cache.invalidateAll();
        return adminView();
    }

    /** A cover on it changed ({@code CoverService}). */
    public void forget() {
        cache.invalidateAll();
    }

    private Creator huddle() {
        return creatorRepository.findByKey(Creator.HUDDLE)
                .orElseThrow(() -> new IllegalStateException("The Huddle creator row is missing (V155)"));
    }
}
