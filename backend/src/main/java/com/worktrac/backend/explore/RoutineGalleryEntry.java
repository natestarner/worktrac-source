package com.worktrac.backend.explore;

import com.worktrac.backend.cover.Covered;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * One of a creator's routines and whether Explore shows it (V156). Explore shows a routine only while
 * this says shown, the routine still has a share code, and it still belongs to the creator's login.
 */
@Entity
@Table(name = "routine_gallery")
public class RoutineGalleryEntry implements Covered {

    @Id
    @Column(name = "routine_id")
    private Long routineId;

    @Column(name = "creator_id", nullable = false)
    private Long creatorId;

    @Column(name = "shown", nullable = false)
    private boolean shown;

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    // Its cover photo (V234), or null. Whose it is, is creatorId: on a copy somebody added, the creator's.
    @JdbcTypeCode(SqlTypes.UUID)
    @Column(name = "cover_photo_id")
    private UUID coverPhotoId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected RoutineGalleryEntry() {
    }

    public RoutineGalleryEntry(Long routineId, Long creatorId, Instant now) {
        this.routineId = routineId;
        this.creatorId = creatorId;
        this.updatedAt = now;
    }

    public Long getRoutineId() {
        return routineId;
    }

    @Override
    public Long getCreatorId() {
        return creatorId;
    }

    public boolean isShown() {
        return shown;
    }

    public int getSortOrder() {
        return sortOrder;
    }

    @Override
    public UUID getCoverPhotoId() {
        return coverPhotoId;
    }

    /** @param photoId null takes it off */
    public void cover(Long creatorId, UUID photoId, Instant now) {
        this.creatorId = creatorId;
        this.coverPhotoId = photoId;
        this.updatedAt = now;
    }

    public void show(boolean shown, Instant now) {
        this.shown = shown;
        this.updatedAt = now;
    }
}
