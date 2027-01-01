package com.worktrac.backend.cover;

import com.worktrac.backend.explore.Creator;
import com.worktrac.backend.explore.CreatorRepository;
import com.worktrac.backend.explore.ProgramGalleryEntry;
import com.worktrac.backend.explore.ProgramGalleryRepository;
import com.worktrac.backend.explore.RoutineGalleryEntry;
import com.worktrac.backend.explore.RoutineGalleryRepository;
import java.time.Clock;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/**
 * The cover photos of routines and programs: reading them, and carrying them to a copy. {@link CoverService} is
 * the one way a creator changes theirs.
 *
 * <p>A copy made from a creator's link keeps the photo on a gallery row of its own, never shown in Explore
 * (V234), so it stays when the creator stops sharing, deletes theirs or takes the photo off. A new photo or
 * framing reaches it the way everything else does, with "Update my copy". Whoever opens a link of THAT copy
 * gets no photo: it goes out only from the creator it belongs to.
 *
 * <p>Called inside the transactions of the routine and program services, after their guards have run.
 */
@Component
public class Covers {

    private final RoutineGalleryRepository routines;
    private final ProgramGalleryRepository programs;
    private final CreatorPhotoRepository photos;
    private final CreatorRepository creators;
    private final PhotoStore store;
    private final Clock clock;

    public Covers(RoutineGalleryRepository routines, ProgramGalleryRepository programs, CreatorPhotoRepository photos,
                  CreatorRepository creators, PhotoStore store, Clock clock) {
        this.routines = routines;
        this.programs = programs;
        this.photos = photos;
        this.creators = creators;
        this.store = store;
        this.clock = clock;
    }

    // ── Reading ────────────────────────────────────────────────────────────────────────────────

    /** The covers these routines have, by routine id: a creator's own, and the one a copy came with. */
    public Map<Long, CoverDto> ofRoutines(Collection<Long> routineIds) {
        return dtos(routineIds.isEmpty() ? List.of() : routines.findWithCoverByRoutineIdIn(routineIds).stream()
                .map(row -> new Cover(row.getRoutineId(), row.getCoverPhotoId())).toList());
    }

    public Map<Long, CoverDto> ofPrograms(Collection<Long> programIds) {
        return dtos(programIds.isEmpty() ? List.of() : programs.findWithCoverByProgramIdIn(programIds).stream()
                .map(row -> new Cover(row.getProgramId(), row.getCoverPhotoId())).toList());
    }

    /** The same as anyone with a link sees them: only the creator's own photos, on the creator's own routines. */
    public Map<Long, CoverDto> ofShared(Collection<Long> routineIds, Optional<Creator> creator) {
        if (creator.isEmpty() || routineIds.isEmpty()) {
            return Map.of();
        }
        return dtos(routines.findWithCoverByRoutineIdIn(routineIds).stream()
                .filter(row -> row.getCreatorId().equals(creator.get().getId()))
                .map(row -> new Cover(row.getRoutineId(), row.getCoverPhotoId())).toList());
    }

    public CoverDto ofSharedProgram(Long programId, Optional<Creator> creator) {
        return creator.flatMap(c -> programs.findById(programId)
                        .filter(row -> row.getCoverPhotoId() != null && row.getCreatorId().equals(c.getId())))
                .map(row -> dtos(List.of(new Cover(programId, row.getCoverPhotoId()))).get(programId)).orElse(null);
    }

    /** Whether this login may put a photo on its own routines and programs. */
    public boolean mayAdd(Long userId) {
        return store.isOn() && userId != null && creators.findFirstByLoginUserId(userId).isPresent();
    }

    private record Cover(Long of, UUID photoId) {
    }

    private Map<Long, CoverDto> dtos(List<Cover> covers) {
        // Without storage there is no address to give out (a database copied somewhere that has none).
        if (covers.isEmpty() || !store.isOn()) {
            return Map.of();
        }
        Map<UUID, CreatorPhoto> byId = photos.findAllById(covers.stream().map(Cover::photoId).distinct().toList()).stream()
                .collect(Collectors.toMap(CreatorPhoto::getId, Function.identity()));
        Map<Long, CoverDto> out = new HashMap<>();
        covers.forEach(cover -> out.put(cover.of(), dto(byId.get(cover.photoId()))));
        return out;
    }

    CoverDto dto(CreatorPhoto photo) {
        return new CoverDto(store.urlOf(smallFile(photo.getId())), store.urlOf(largeFile(photo.getId())),
                photo.getWidth(), photo.getHeight(), Map.copyOf(photo.getFramings()));
    }

    static String largeFile(UUID photoId) {
        return photoId + ".jpg";
    }

    static String smallFile(UUID photoId) {
        return photoId + "-600.jpg";
    }

    // ── A copy ─────────────────────────────────────────────────────────────────────────────────

    /**
     * Whether taking the source as it is now gives the copy another photo. Never when the source has none: a
     * creator who takes theirs off takes it from nobody. Never either when the copy is a creator's, who has put
     * their own on it.
     *
     * @param sourceMaker the login that made the source; {@code copyMaker} the copy's
     */
    public boolean routineChanges(Long sourceId, Long sourceMaker, Long copyId, Long copyMaker) {
        return newFor(offered(routines.findById(sourceId), sourceMaker), copyId == null ? Optional.empty() : routines.findById(copyId), copyMaker);
    }

    public boolean programChanges(Long sourceId, Long sourceMaker, Long copyId, Long copyMaker) {
        return newFor(offered(programs.findById(sourceId), sourceMaker), programs.findById(copyId), copyMaker);
    }

    /** Gives the copy the source's photo, when that is another one. */
    public boolean takeForRoutine(Long sourceId, Long sourceMaker, Long copyId, Long copyMaker) {
        boolean changes = routineChanges(sourceId, sourceMaker, copyId, copyMaker);
        if (changes) {
            routines.findById(sourceId).ifPresent(theirs -> coverRoutine(copyId, theirs.getCreatorId(), theirs.getCoverPhotoId()));
        }
        return changes;
    }

    public boolean takeForProgram(Long sourceId, Long sourceMaker, Long copyId, Long copyMaker) {
        boolean changes = programChanges(sourceId, sourceMaker, copyId, copyMaker);
        if (changes) {
            programs.findById(sourceId).ifPresent(theirs -> coverProgram(copyId, theirs.getCreatorId(), theirs.getCoverPhotoId()));
        }
        return changes;
    }

    /** "Copy to..." inside a household: the copy looks like the one it was made from, whoever made that. */
    public void copyWithin(Long routineId, Long copyId) {
        routines.findById(routineId).filter(row -> row.getCoverPhotoId() != null)
                .ifPresent(row -> coverRoutine(copyId, row.getCreatorId(), row.getCoverPhotoId()));
    }

    /** The same for a program given to somebody in the household. */
    public void copyProgramWithin(Long programId, Long copyId) {
        programs.findById(programId).filter(row -> row.getCoverPhotoId() != null)
                .ifPresent(row -> coverProgram(copyId, row.getCreatorId(), row.getCoverPhotoId()));
    }

    UUID photoOfRoutine(Long routineId) {
        return routines.findById(routineId).map(RoutineGalleryEntry::getCoverPhotoId).orElse(null);
    }

    UUID photoOfProgram(Long programId) {
        return programs.findById(programId).map(ProgramGalleryEntry::getCoverPhotoId).orElse(null);
    }

    void coverRoutine(Long routineId, Long creatorId, UUID photoId) {
        RoutineGalleryEntry row = routines.findById(routineId)
                .orElseGet(() -> new RoutineGalleryEntry(routineId, creatorId, clock.instant()));
        row.cover(creatorId, photoId, clock.instant());
        routines.saveAndFlush(row);
    }

    void coverProgram(Long programId, Long creatorId, UUID photoId) {
        ProgramGalleryEntry row = programs.findById(programId)
                .orElseGet(() -> new ProgramGalleryEntry(programId, creatorId, clock.instant()));
        row.cover(creatorId, photoId, clock.instant());
        programs.saveAndFlush(row);
    }

    // What the source gives away: a photo its own maker put there.
    private <T extends Covered> Optional<T> offered(Optional<T> source, Long maker) {
        return source.filter(row -> row.getCoverPhotoId() != null && isBy(row, maker));
    }

    private boolean newFor(Optional<? extends Covered> offered, Optional<? extends Covered> copy, Long copyMaker) {
        return offered.isPresent() && copy.filter(row -> row.getCoverPhotoId() != null)
                .map(row -> !row.getCoverPhotoId().equals(offered.get().getCoverPhotoId()) && !isBy(row, copyMaker))
                .orElse(true);
    }

    private boolean isBy(Covered row, Long maker) {
        return maker != null && creators.findById(row.getCreatorId()).map(Creator::getLoginUserId).filter(maker::equals).isPresent();
    }
}
