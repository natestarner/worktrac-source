package com.worktrac.backend.cover;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * A photo a creator uploaded (V232), and how each place frames it (V233). Its two files are in the
 * {@link PhotoStore}, named by this id. Never changed once saved: another framing is another photo, so a copy
 * somebody made keeps what it has until they take the update.
 */
@Entity
@Table(name = "creator_photos")
public class CreatorPhoto {

    @Id
    @JdbcTypeCode(SqlTypes.UUID)
    @Column(name = "id")
    private UUID id;

    @Column(name = "creator_id", nullable = false, updatable = false)
    private Long creatorId;

    @Column(name = "width", nullable = false, updatable = false)
    private int width;

    @Column(name = "height", nullable = false, updatable = false)
    private int height;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "uploaded_at", nullable = false, updatable = false)
    private Instant uploadedAt;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "creator_photo_framings", joinColumns = @JoinColumn(name = "photo_id"))
    @MapKeyColumn(name = "place")
    @Fetch(FetchMode.SUBSELECT)
    private Map<String, Framing> framings = new HashMap<>();

    protected CreatorPhoto() {
    }

    CreatorPhoto(UUID id, Long creatorId, int width, int height, Map<String, Framing> framings, Instant uploadedAt) {
        this.id = id;
        this.creatorId = creatorId;
        this.width = width;
        this.height = height;
        this.framings = new HashMap<>(framings);
        this.uploadedAt = uploadedAt;
    }

    public UUID getId() {
        return id;
    }

    public Long getCreatorId() {
        return creatorId;
    }

    public int getWidth() {
        return width;
    }

    public int getHeight() {
        return height;
    }

    public Map<String, Framing> getFramings() {
        return framings;
    }
}
