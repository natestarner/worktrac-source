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
 * One of a creator's programs and whether Explore shows it (V220): {@link RoutineGalleryEntry}, for a program.
 */
@Entity
@Table(name = "program_gallery")
public class ProgramGalleryEntry implements Covered {

    @Id
    @Column(name = "program_id")
    private Long programId;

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

    protected ProgramGalleryEntry() {
    }

    public ProgramGalleryEntry(Long programId, Long creatorId, Instant now) {
        this.programId = programId;
        this.creatorId = creatorId;
        this.updatedAt = now;
    }

    public Long getProgramId() {
        return programId;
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
