package com.worktrac.backend.cover;

import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.common.ServiceUnavailableException;
import com.worktrac.backend.explore.CreatorRepository;
import com.worktrac.backend.explore.ExploreService;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.program.ProgramShareService;
import com.worktrac.backend.routine.RoutineShareService;
import java.time.Clock;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A creator putting a cover photo on their own routine or program, framing it again, and taking it off.
 *
 * <p><b>Who:</b> only the login a creators row names ({@code Creator#getLoginUserId}), on what is its own to
 * share. Today that is Huddle's.
 *
 * <p>A new photo or framing counts as a change to what the routine holds, so whoever added it is offered it
 * ("Update my copy"). Taking the photo off isn't: copies keep it, so there is nothing to offer.
 *
 * <p>No database connection is held while a picture is opened or sent to storage. The photo's row is saved
 * before its files, so a write that stops halfway leaves a row nothing uses, which {@link UnusedPhotos} clears.
 */
@Service
public class CoverService {

    private static final Logger log = LoggerFactory.getLogger(CoverService.class);

    private final CreatorRepository creators;
    private final CreatorPhotoRepository photos;
    private final Covers covers;
    private final CoverImages images;
    private final PhotoStore store;
    private final RoutineShareService routines;
    private final ProgramShareService programs;
    private final ExploreService explore;
    private final TransactionTemplate transaction;
    private final Clock clock;

    public CoverService(CreatorRepository creators, CreatorPhotoRepository photos, Covers covers, CoverImages images,
                        PhotoStore store, RoutineShareService routines, ProgramShareService programs,
                        ExploreService explore, PlatformTransactionManager transactionManager, Clock clock) {
        this.creators = creators;
        this.photos = photos;
        this.covers = covers;
        this.images = images;
        this.store = store;
        this.routines = routines;
        this.programs = programs;
        this.explore = explore;
        this.transaction = new TransactionTemplate(transactionManager);
        this.clock = clock;
    }

    /** What the photo goes on, asked again in each transaction: a routine or a program of this login's own. */
    private interface Target {

        /** 404 for one not on the person's list, 403 for one that isn't this login's own. */
        void requireOwn();

        /** Null for none. */
        UUID photoId();

        void cover(Long creatorId, UUID photoId);

        void changed();
    }

    // ── The three writes ───────────────────────────────────────────────────────────────────────

    public void addToRoutine(AccountAccess access, Long personId, Long routineId, byte[] upload, Framing framing) {
        add(access, routine(access, personId, routineId), upload, framing);
    }

    public void addToProgram(AccountAccess access, Long personId, Long programId, byte[] upload, Framing framing) {
        add(access, program(access, personId, programId), upload, framing);
    }

    public void frameOnRoutine(AccountAccess access, Long personId, Long routineId, Framing framing) {
        frame(access, routine(access, personId, routineId), framing);
    }

    public void frameOnProgram(AccountAccess access, Long personId, Long programId, Framing framing) {
        frame(access, program(access, personId, programId), framing);
    }

    public void removeFromRoutine(AccountAccess access, Long personId, Long routineId) {
        remove(access, routine(access, personId, routineId));
    }

    public void removeFromProgram(AccountAccess access, Long personId, Long programId) {
        remove(access, program(access, personId, programId));
    }

    private void add(AccountAccess access, Target target, byte[] upload, Framing framing) {
        Long creatorId = transaction.execute(status -> requireAllowed(access, target));
        CoverImages.Files files = images.filesOf(upload);
        save(access, target, new CreatorPhoto(UUID.randomUUID(), creatorId, files.width(), files.height(),
                Map.of(Framing.ALL, framing), clock.instant()), files.large(), files.small());
    }

    private void frame(AccountAccess access, Target target, Framing framing) {
        CreatorPhoto now = transaction.execute(status -> {
            Long creatorId = requireAllowed(access, target);
            UUID photoId = target.photoId();
            return (photoId == null ? Optional.<CreatorPhoto>empty() : photos.findById(photoId))
                    .filter(photo -> photo.getCreatorId().equals(creatorId))
                    .orElseThrow(() -> new NotFoundException("There's no photo here to move. Choose one first."));
        });
        if (framing.equals(now.getFramings().get(Framing.ALL))) {
            return;
        }
        Map<String, Framing> framings = new HashMap<>(now.getFramings());
        framings.put(Framing.ALL, framing);
        byte[] large = stored(() -> store.get(Covers.largeFile(now.getId())));
        byte[] small = stored(() -> store.get(Covers.smallFile(now.getId())));
        save(access, target, new CreatorPhoto(UUID.randomUUID(), now.getCreatorId(), now.getWidth(), now.getHeight(),
                framings, clock.instant()), large, small);
    }

    private void remove(AccountAccess access, Target target) {
        transaction.executeWithoutResult(status -> {
            Long creatorId = requireAllowed(access, target);
            if (target.photoId() != null) {
                target.cover(creatorId, null);
            }
        });
        explore.forget();
    }

    private void save(AccountAccess access, Target target, CreatorPhoto photo, byte[] large, byte[] small) {
        photos.saveAndFlush(photo);
        stored(() -> {
            store.put(Covers.largeFile(photo.getId()), large);
            store.put(Covers.smallFile(photo.getId()), small);
            return null;
        });
        transaction.executeWithoutResult(status -> {
            target.cover(requireAllowed(access, target), photo.getId());
            target.changed();
        });
        explore.forget();
    }

    private <T> T stored(Supplier<T> work) {
        try {
            return work.get();
        } catch (RuntimeException e) {
            log.error("Photo storage didn't answer", e);
            throw new ServiceUnavailableException("Huddle couldn't save that photo just now. Try again in a moment.");
        }
    }

    private Long requireAllowed(AccountAccess access, Target target) {
        target.requireOwn();
        if (!covers.mayAdd(access.userId())) {
            throw new ForbiddenException("Cover photos aren't switched on for you.");
        }
        return creators.findFirstByLoginUserId(access.userId()).orElseThrow().getId();
    }

    // ── What it goes on ────────────────────────────────────────────────────────────────────────

    private Target routine(AccountAccess access, Long personId, Long routineId) {
        return new Target() {
            @Override
            public void requireOwn() {
                routines.requireOwn(access, personId, routineId);
            }

            @Override
            public UUID photoId() {
                return covers.photoOfRoutine(routineId);
            }

            @Override
            public void cover(Long creatorId, UUID photoId) {
                covers.coverRoutine(routineId, creatorId, photoId);
            }

            @Override
            public void changed() {
                routines.markCoverChanged(routines.requireOwn(access, personId, routineId));
            }
        };
    }

    private Target program(AccountAccess access, Long personId, Long programId) {
        return new Target() {
            @Override
            public void requireOwn() {
                programs.requireOwn(access, personId, programId);
            }

            @Override
            public UUID photoId() {
                return covers.photoOfProgram(programId);
            }

            @Override
            public void cover(Long creatorId, UUID photoId) {
                covers.coverProgram(programId, creatorId, photoId);
            }

            @Override
            public void changed() {
                programs.requireOwn(access, personId, programId).markContentChanged();
            }
        };
    }
}
